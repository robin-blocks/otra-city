// Compare the PR's assignments with live main immediately before auto-merge.
// A stale submission stays open for reassignment instead of sharing a door.
import { readFileSync } from 'node:fs';

const read = file => JSON.parse(readFileSync(file, 'utf8')).lots;
const main = read(process.argv[2]);
const holders = new Map(Object.entries(main).map(([slug, lot]) => [lot, slug]));
for (const [slug, lot] of Object.entries(read('public/plots/lots.json'))) {
  if (Object.hasOwn(main, slug) && main[slug] !== lot) throw new Error(`${slug} already has a different address on main`);
  const owner = holders.get(lot);
  if (owner && owner !== slug) throw new Error(`${lot} already belongs to ${owner}. Reassign ${slug} from updated main before merging.`);
  holders.set(lot, slug);
}
