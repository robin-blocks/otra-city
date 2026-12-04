// node gen.mjs <site> <day> [folder] -> the prompt for that run, from prompt.md.
// [folder] is the folder the agents work in (default: this one). During the run
// it was a scratch folder holding only lib.mjs, place.mjs, iso.js, data/, sites/,
// notes/ and tmp/; these organiser scripts and prompt.md sat outside it.
import { readFileSync, existsSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
const DIR = process.argv[4] || dirname(fileURLToPath(import.meta.url));
const [site, day] = process.argv.slice(2);
const first = !existsSync(join(DIR, 'notes', `${site}.md`)) && !JSON.parse(readFileSync(join(DIR, 'data', 'state.json'), 'utf8')).ledger.some((e) => e.site === site && e.day < Number(day));
const t = readFileSync(new URL('./prompt.md', import.meta.url), 'utf8').replace(/<!--[\s\S]*?-->\n/, '')
  .replaceAll('{RUN}', first ? 'This is your first run.' : 'You have run before: your notes from earlier days are in notes/{SITE}.md.')
  .replaceAll('{SITE}', site).replaceAll('{DAY}', day).replaceAll('{POINTS}', first ? '60' : '24').replaceAll('{DIR}', DIR);
console.log(t);
