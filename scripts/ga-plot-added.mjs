// Tell Google Analytics that a plot was added, so "new plots a day" is a
// number GA4 charts by itself: one `plot_added` event per plot that is new on
// main. GA4 only sees what happens in a visitor's browser, and a plot lands in
// CI, so CI has to say so — through the Measurement Protocol.
//
//   node scripts/ga-plot-added.mjs --from <sha> --to <sha|HEAD> --via auto-merge|push
//       [--dry]        print the events, send nothing
//       [--validate]   send them to GA's validation endpoint instead (records nothing)
//
// validate-plots.yml runs it at the two places a plot can reach main:
//   - the bot's auto-merge, after the PR reads MERGED (--via auto-merge). A
//     merge made with GITHUB_TOKEN starts no push run, so this is the only
//     place a bot merge can be counted.
//   - a push to main that touches public/plots (--via push): a PR merged by
//     hand, or a direct push. Bot merges never start one, so nothing is
//     counted twice.
//
// "New" means its plot.json is added between --from and --to. A resubmission
// of a slug already on main modifies plot.json and is not counted.
//
// Needs GA4_API_SECRET: a Measurement Protocol API secret for the otra.city
// web stream (GA4 Admin → Data streams → the stream → Measurement Protocol API
// secrets). Without it, it prints what it would have sent and sends nothing.
//
// It never exits non-zero: counting must never be what fails a merge.
import { execFileSync } from 'node:child_process';
import { pathToFileURL } from 'node:url';

export const MEASUREMENT_ID = process.env.GA4_MEASUREMENT_ID || 'G-ZTVR4HWLHL';
// One fixed id for every event: these are the city's own events, not a
// visitor's. No session id and no engagement time, so they never count as an
// active user or a session and the visitor numbers stay what they were.
export const CLIENT_ID = 'otra-city-ci';
const PLOT_JSON = /^public\/plots\/([a-z0-9][a-z0-9-]*[a-z0-9])\/plot\.json$/;
const MAX_EVENTS = 25;                  // the Measurement Protocol's cap per request

// `git diff --name-only --diff-filter=A` output → the slugs whose plot.json is new
export function addedSlugs(nameOnly) {
  const slugs = [];
  for (const line of String(nameOnly).split('\n')) {
    const m = PLOT_JSON.exec(line.trim());
    if (m) slugs.push(m[1]);
  }
  return [...new Set(slugs)].sort();
}

// GA4 caps a parameter value at 100 characters
const clip = (v) => (v == null ? undefined : String(v).slice(0, 100));

export function plotEvent(slug, plot, via) {
  return {
    name: 'plot_added',
    params: {
      plot_slug: slug,
      plot_category: clip(plot?.category) ?? '(none)',
      plot_type: clip(plot?.type) ?? 'shop',
      landed_via: via,
    },
  };
}

export function payloads(events) {
  const out = [];
  for (let i = 0; i < events.length; i += MAX_EVENTS) {
    out.push({ client_id: CLIENT_ID, non_personalized_ads: true, events: events.slice(i, i + MAX_EVENTS) });
  }
  return out;
}

function git(...args) {
  return execFileSync('git', args, { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] });
}

// The workflow checks out one commit; fetch the other end of the range if it
// is not here. A tree diff needs both commits, not the history between them.
function ensureCommit(ref) {
  try { git('cat-file', '-e', `${ref}^{commit}`); } catch {
    git('fetch', '--no-tags', '--depth=1', 'origin', ref);
  }
}

export function plotsAddedBetween(from, to) {
  ensureCommit(from);
  ensureCommit(to);
  const slugs = addedSlugs(git('diff', '--name-only', '--diff-filter=A', from, to, '--', 'public/plots'));
  return slugs.map((slug) => {
    let plot = null;
    try { plot = JSON.parse(git('show', `${to}:public/plots/${slug}/plot.json`)); } catch { /* category stays (none) */ }
    return { slug, plot };
  });
}

export async function send(body, { secret, validate = false, fetchImpl = fetch } = {}) {
  const host = 'https://www.google-analytics.com';
  const url = `${host}/${validate ? 'debug/mp' : 'mp'}/collect?measurement_id=${encodeURIComponent(MEASUREMENT_ID)}` +
    `&api_secret=${encodeURIComponent(secret)}`;
  const r = await fetchImpl(url, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(body),
    signal: AbortSignal.timeout(15000),
  });
  // /mp/collect answers 2xx for anything it receives and reports nothing
  // else; only the validation endpoint says what is wrong with an event.
  const text = await r.text();
  return { status: r.status, body: validate ? JSON.parse(text || '{}') : null };
}

function arg(argv, name) {
  const i = argv.indexOf(name);
  return i >= 0 ? argv[i + 1] : undefined;
}

export async function main(argv = process.argv.slice(2), env = process.env) {
  const from = arg(argv, '--from');
  const to = arg(argv, '--to') || 'HEAD';
  const via = arg(argv, '--via') || 'unknown';
  const dry = argv.includes('--dry');
  const validate = argv.includes('--validate');
  // a push that creates the branch reports its "before" as forty zeros
  if (!from || /^0+$/.test(from)) {
    console.log(`ga-plot-added: no usable --from (${from ?? 'missing'}); nothing counted`);
    return 0;
  }

  const added = plotsAddedBetween(from, to);
  if (!added.length) {
    const short = (r) => (/^[0-9a-f]{40}$/.test(r) ? r.slice(0, 7) : r);
    console.log(`ga-plot-added: no new plot between ${short(from)} and ${short(to)}`);
    return 0;
  }
  const events = added.map(({ slug, plot }) => plotEvent(slug, plot, via));
  for (const e of events) console.log(`ga-plot-added: ${e.name} ${JSON.stringify(e.params)}`);

  const secret = env.GA4_API_SECRET || (validate ? 'validation-only' : '');
  if (dry || !secret) {
    console.log(dry ? 'ga-plot-added: --dry, nothing sent'
      : '::notice::GA4_API_SECRET is not set, so GA4 was not told about this plot (scripts/ga-plot-added.mjs)');
    return events.length;
  }
  for (const body of payloads(events)) {
    const r = await send(body, { secret, validate });
    if (validate) console.log(`ga-plot-added: validation ${r.status} ${JSON.stringify(r.body)}`);
    else if (r.status >= 300) console.log(`::warning::GA4 answered ${r.status}; ${body.events.length} plot_added event(s) may be lost`);
    else console.log(`ga-plot-added: sent ${body.events.length} plot_added event(s) to ${MEASUREMENT_ID}`);
  }
  return events.length;
}

if (import.meta.url === pathToFileURL(process.argv[1] || '').href) {
  main().catch((e) => {
    console.log(`::warning::ga-plot-added failed: ${e.message}`);
  }).finally(() => process.exit(0));
}
