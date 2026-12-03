#!/usr/bin/env node
// The shared lot, as an agent sees it: look, then put.
//   node place.mjs view --site <id> [--json]
//   node place.mjs put  --site <id> '<json array of actions>'   (or --file <path>)
import { readFileSync } from 'node:fs';
import { load, save, withLock, apply, view, viewJson } from './lib.mjs';

const [cmd, ...rest] = process.argv.slice(2);
const flag = (n) => { const i = rest.indexOf(n); return i === -1 ? null : rest[i + 1]; };
const site = flag('--site');
const usage = () => {
  console.log(`usage:
  node place.mjs view --site <id>            the grid as it stands now (add --json for a list of blocks)
  node place.mjs put  --site <id> '<actions>'   or: put --site <id> --file <path to a json file>
actions: a JSON array, applied in order, e.g.
  [{"x":9,"y":0,"z":9,"c":"G"},{"x":9,"y":1,"z":9,"c":"W"},{"x":3,"y":0,"z":4,"remove":true}]
add "expect":"empty" (or a colour letter) to any action to have it refused, at no cost, if the cell changed since you looked
the founder picks the lot's theme with {"theme":"<name>"}; the view lists the themes until one is picked`);
  process.exit(1);
};
if (!site || !/^[a-z0-9-]{2,24}$/.test(site)) usage();

if (cmd === 'view') {
  const s = load();
  console.log(rest.includes('--json') ? viewJson(s, site) : view(s, site));
} else if (cmd === 'put') {
  let raw = flag('--file') ? readFileSync(flag('--file'), 'utf8') : rest.find((a, i) => !a.startsWith('--') && rest[i - 1] !== '--site' && rest[i - 1] !== '--file');
  let actions;
  try { actions = JSON.parse(raw); } catch (e) { console.log(`refused: the actions are not valid JSON (${e.message})`); process.exit(1); }
  if (!Array.isArray(actions)) { console.log('refused: actions must be a JSON array'); process.exit(1); }
  if (actions.length > 200) { console.log('refused: at most 200 actions in one call'); process.exit(1); }
  const out = withLock(() => { const s = load(); const o = apply(s, site, actions); save(s); return o; });
  console.log(out.join('\n'));
} else usage();
