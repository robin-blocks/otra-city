// Tell Robin when a shop with a LinkedIn page lands, so it can be featured on
// otra.city's own LinkedIn page and tagged (Robin, 2026-12-19: "set up an alert
// so I'll get notified if a new company lists a plot with a linkedin page").
//
//   node scripts/linkedin-alert.mjs --from <sha> --to <sha|HEAD> [--dry]
//
// One GitHub issue per shop, labelled `linkedin-lead` and assigned to the
// repository's owner, so the notice arrives the way GitHub already reaches
// him: email and the mobile app. An issue rather than a message somewhere
// else because it needs no secret, and because it is also the to-do list:
// close it once the shop is featured.
//
// What counts: a plot.json between --from and --to whose `linkedin`
// (lib/linkedin.mjs) is set now and was not, or was something else, before.
// A new listing that sends one, and a listing already in the city that adds
// one on resubmission, both count; a resubmission that changes nothing about
// it does not. An issue is never opened twice for the same shop and page:
// each carries a marker that the next run looks for, open or closed.
//
// validate-plots.yml runs it where scripts/ga-plot-added.mjs runs, the only
// two places a plot reaches main: the bot's auto-merge, and a push to main.
//
// It never exits non-zero: an alert must never be what fails a merge.
import { execFileSync } from 'node:child_process';
import { pathToFileURL } from 'node:url';
import { isLinkedIn, linkedInLabel } from '../lib/linkedin.mjs';

export const LABEL = 'linkedin-lead';
const ORIGIN = 'https://otra.city';
const PLOT_JSON = /^public\/plots\/([a-z0-9][a-z0-9-]*[a-z0-9])\/plot\.json$/;

// `git diff --name-status` output → [{ slug, added }] for every plot.json
// added or modified (a rename's new side counts as added)
export function changedPlots(nameStatus) {
  const out = new Map();
  for (const line of String(nameStatus).split('\n')) {
    const parts = line.trim().split('\t');
    if (parts.length < 2) continue;
    const status = parts[0][0];
    const path = parts[parts.length - 1];
    const m = PLOT_JSON.exec(path);
    if (!m || !'AMR'.includes(status)) continue;
    out.set(m[1], { slug: m[1], added: status !== 'M' });
  }
  return [...out.values()].sort((a, b) => a.slug.localeCompare(b.slug));
}

// The shops worth a notice: `linkedin` set now, and not the same before
export function leads(changes) {
  return changes.filter(({ before, after }) =>
    isLinkedIn(after?.linkedin) && before?.linkedin !== after.linkedin);
}

export const marker = (slug, linkedin) => `<!-- linkedin-lead: ${slug} ${linkedin} -->`;

export function issueFor({ slug, added, after, before, lot, address }) {
  const li = after.linkedin;
  const lotUrl = lot ? `${ORIGIN}/lot/${lot}` : `${ORIGIN}/s/${slug}`;
  const where = address ? ` at ${address}` : '';
  const what = added ? 'A new shop has listed' : (before?.linkedin ? 'A shop changed its LinkedIn page' : 'A shop already in the city added its LinkedIn page');
  const title = `LinkedIn: ${after.name || slug}${where}`;
  const body = [
    `${what}${where}.`,
    '',
    `- **Shop:** ${after.name || slug} (\`${slug}\`)`,
    `- **LinkedIn:** ${li}`,
    `- **Listing page:** ${lotUrl}`,
    `- **Walk there:** ${ORIGIN}/s/${slug}`,
    after.url ? `- **Website:** ${after.url}` : null,
    after.tagline ? `- **Says:** ${after.tagline}` : null,
    after.category ? `- **Category:** ${after.category}` : null,
    after.builder ? `- **Listed by:** ${after.builder}` : null,
    before?.linkedin ? `- **Was:** ${before.linkedin}` : null,
    '',
    /\/in\//.test(li)
      ? `This is a person's profile, not a company page. otra.city's LinkedIn page can only tag a person who follows it, so tag them from your own profile, or in a reshare of the page's post.`
      : `It's a company page, so otra.city's LinkedIn page can tag it: type @ and the name, or paste ${linkedInLabel(li)} into the post.`,
    '',
    'To feature it: walk there, take a selfie with the shop behind you, and post it from otra.city\'s LinkedIn page with the tag and the listing link ' +
      `(${lotUrl}?utm_source=linkedin&utm_medium=social&utm_campaign=spotlight). Close this issue once it's posted.`,
    '',
    marker(slug, li),
  ].filter((l) => l !== null).join('\n');
  return { title: title.slice(0, 240), body };
}

function git(...args) {
  return execFileSync('git', args, { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] });
}
function ensureCommit(ref) {
  try { git('cat-file', '-e', `${ref}^{commit}`); } catch {
    git('fetch', '--no-tags', '--depth=1', 'origin', ref);
  }
}
const showJson = (ref, path) => {
  try { return JSON.parse(git('show', `${ref}:${path}`)); } catch { return null; }
};

export function leadsBetween(from, to) {
  ensureCommit(from);
  ensureCommit(to);
  const changed = changedPlots(git('diff', '--name-status', '-M', from, to, '--', 'public/plots'));
  if (!changed.length) return [];
  const index = showJson(to, 'public/plots/index.json');
  const plat = showJson(to, 'public/city/lots.json');
  const found = changed.map(({ slug, added }) => ({
    slug, added,
    before: added ? null : showJson(from, `public/plots/${slug}/plot.json`),
    after: showJson(to, `public/plots/${slug}/plot.json`),
  }));
  return leads(found).map((l) => {
    const lot = l.after.lot || index?.lots?.find((x) => x.slug === l.slug)?.lot || null;
    return { ...l, lot, address: (lot && plat?.lots?.[lot]?.address) || null };
  });
}

function gh(args, input) {
  return execFileSync('gh', args, { encoding: 'utf8', input, stdio: [input ? 'pipe' : 'ignore', 'pipe', 'pipe'] });
}

function arg(argv, name) {
  const i = argv.indexOf(name);
  return i >= 0 ? argv[i + 1] : undefined;
}

export async function main(argv = process.argv.slice(2), env = process.env) {
  const from = arg(argv, '--from');
  const to = arg(argv, '--to') || 'HEAD';
  const dry = argv.includes('--dry');
  if (!from || /^0+$/.test(from)) {
    console.log(`linkedin-alert: no usable --from (${from ?? 'missing'}); nothing checked`);
    return 0;
  }
  const found = leadsBetween(from, to);
  if (!found.length) {
    console.log('linkedin-alert: no shop with a new LinkedIn page in this range');
    return 0;
  }
  const issues = found.map((l) => ({ lead: l, ...issueFor(l) }));
  if (dry || !env.GH_TOKEN) {
    for (const i of issues) console.log(`linkedin-alert: would open "${i.title}"\n${i.body}\n`);
    if (!dry) console.log('::notice::GH_TOKEN is not set, so no linkedin-lead issue was opened (scripts/linkedin-alert.mjs)');
    return issues.length;
  }
  const repo = env.GITHUB_REPOSITORY;
  const owner = env.GITHUB_REPOSITORY_OWNER || (repo || '').split('/')[0];
  const R = repo ? ['--repo', repo] : [];
  try {
    gh(['label', 'create', LABEL, ...R, '--color', '0A66C2', '--description', 'a shop with a LinkedIn page, to feature on otra.city\'s LinkedIn page', '--force']);
  } catch (e) { console.log(`::warning::could not create the ${LABEL} label: ${String(e.stderr || e.message).trim().slice(0, 200)}`); }
  let existing = '';
  try {
    existing = gh(['issue', 'list', ...R, '--label', LABEL, '--state', 'all', '--limit', '500', '--json', 'body', '--jq', '.[].body']);
  } catch (e) { console.log(`::warning::could not list ${LABEL} issues: ${String(e.stderr || e.message).trim().slice(0, 200)}`); }
  let opened = 0;
  for (const i of issues) {
    if (existing.includes(marker(i.lead.slug, i.lead.after.linkedin))) {
      console.log(`linkedin-alert: "${i.title}" already has an issue`);
      continue;
    }
    const args = ['issue', 'create', ...R, '--title', i.title, '--body-file', '-', '--label', LABEL];
    try {
      console.log(`linkedin-alert: ${gh(owner ? [...args, '--assignee', owner] : args, i.body).trim()}`);
      opened++;
    } catch (e) {
      // an assignee the token cannot assign should not cost the notice itself
      try { console.log(`linkedin-alert: ${gh(args, i.body).trim()} (unassigned)`); opened++; }
      catch (e2) { console.log(`::warning::could not open "${i.title}": ${String(e2.stderr || e2.message).trim().slice(0, 200)}`); }
    }
  }
  return opened;
}

if (import.meta.url === pathToFileURL(process.argv[1] || '').href) {
  main().catch((e) => console.log(`::warning::linkedin-alert failed: ${e.message || e}`)).finally(() => process.exit(0));
}
