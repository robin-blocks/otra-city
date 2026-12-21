// Tell Google Analytics that a plot was added, so "new plots a day" is a
// number GA4 charts by itself: one `plot_added` event per plot that is new on
// main. GA4 only sees what happens in a visitor's browser, and a plot lands in
// CI, so CI has to say so — through the Measurement Protocol.
//
//   node scripts/ga-plot-added.mjs --from <sha> --to <sha|HEAD> --via auto-merge|push
//       [--dry]        print the events, send nothing
//       [--validate]   send them to GA's validation endpoint instead (records nothing)
//
//   node scripts/ga-plot-added.mjs --backfill --since <iso> --until <iso> [--dry|--validate]
//       every plot whose plot.json was added on main (HEAD) in that window, each
//       sent with its own merge time, so the days GA4 missed still chart. Run by
//       hand from .github/workflows/ga-backfill.yml, for a stretch when no event
//       went out (before the secret existed, or while it was broken). GA4 would
//       re-date anything older than 72 hours to 72 hours ago (the wrong day), so
//       --since is moved up to 71 hours ago if it is older, and says so. --until must be when sending started working, or
//       those plots are counted twice. A backfill that cannot send fails loudly.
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

// `git log --name-only --diff-filter=A --format=@@%H %ct` → one entry per
// plot.json added, with its commit's committer time (the merge, for a squash)
export function parseAddLog(text) {
  const out = [];
  let sha = null;
  let atMs = null;
  for (const raw of String(text).split('\n')) {
    const line = raw.trim();
    const head = /^@@([0-9a-f]{40}) (\d+)$/.exec(line);
    if (head) { sha = head[1]; atMs = Number(head[2]) * 1000; continue; }
    const m = PLOT_JSON.exec(line);
    if (m && sha) out.push({ sha, atMs, slug: m[1] });
  }
  return out.sort((a, b) => a.atMs - b.atMs || a.slug.localeCompare(b.slug));
}

// GA4 backdates at most 72 hours. An older event is not refused: by default it
// is re-dated to exactly 72 hours ago, which puts it on the wrong day. So a
// backfill sends nothing older than 71 hours (an hour of margin) instead.
export const MAX_AGE_MS = 71 * 3600 * 1000;

// The window a backfill may send: --since is pulled up to GA4's limit, and a
// window that is empty or reaches into the future is refused.
export function backfillWindow(since, until, nowMs = Date.now()) {
  const sinceMs = Date.parse(since);
  const untilMs = Date.parse(until);
  if (!Number.isFinite(sinceMs) || !Number.isFinite(untilMs)) throw new Error('--since and --until must be ISO times');
  if (untilMs > nowMs) throw new Error('--until is in the future');
  const floor = nowMs - MAX_AGE_MS;
  const from = Math.max(sinceMs, floor);
  if (from >= untilMs) throw new Error(`nothing left to send: GA4 takes nothing before ${new Date(floor).toISOString()}`);
  return { sinceMs: from, untilMs, clamped: from > sinceMs };
}

export function plotsAddedOnMain(sinceMs, untilMs) {
  const log = git('log', 'HEAD', `--since=${Math.floor(sinceMs / 1000)}`, `--until=${Math.floor(untilMs / 1000)}`,
    '--diff-filter=A', '--name-only', '--format=@@%H %ct', '--', 'public/plots');
  return parseAddLog(log).filter((a) => a.atMs >= sinceMs && a.atMs < untilMs).map((a) => {
    let plot = null;
    try { plot = JSON.parse(git('show', `${a.sha}:public/plots/${a.slug}/plot.json`)); } catch { /* (none) */ }
    return { ...a, plot };
  });
}

// One request per plot: the request-level timestamp_micros is what places an
// event on the day it happened.
export function backfillPayload(event, atMs) {
  return { client_id: CLIENT_ID, non_personalized_ads: true, timestamp_micros: atMs * 1000, events: [event] };
}

async function backfill(argv, env) {
  const dry = argv.includes('--dry');
  const validate = argv.includes('--validate');
  const { sinceMs, untilMs, clamped } = backfillWindow(arg(argv, '--since'), arg(argv, '--until'));
  const iso = (ms) => new Date(ms).toISOString();
  if (clamped) console.log(`ga-plot-added: --since moved up to ${iso(sinceMs)}, GA4's 72-hour limit; anything earlier stays in git only`);
  const added = plotsAddedOnMain(sinceMs, untilMs);
  console.log(`ga-plot-added: backfill ${iso(sinceMs)} .. ${iso(untilMs)}: ${added.length} new plot(s)`);
  const perDay = {};
  for (const a of added) {
    perDay[iso(a.atMs).slice(0, 10)] = (perDay[iso(a.atMs).slice(0, 10)] || 0) + 1;
    console.log(`ga-plot-added:   ${iso(a.atMs)}  ${a.slug}  (${a.plot?.category ?? '(none)'})`);
  }
  for (const [day, n] of Object.entries(perDay)) console.log(`ga-plot-added:   ${day}: ${n}`);
  if (!added.length || dry) {
    if (dry) console.log('ga-plot-added: --dry, nothing sent');
    return added.length;
  }
  const secret = env.GA4_API_SECRET || (validate ? 'validation-only' : '');
  if (!secret) throw new Error('GA4_API_SECRET is not set; nothing was sent');
  let sent = 0;
  for (const a of added) {
    const body = backfillPayload(plotEvent(a.slug, a.plot, 'backfill'), a.atMs);
    const r = await send(body, { secret, validate });
    if (validate) {
      if (r.body?.validationMessages?.length) throw new Error(`GA4 rejected ${a.slug}: ${JSON.stringify(r.body.validationMessages)}`);
    } else if (r.status >= 300) {
      throw new Error(`GA4 answered ${r.status} for ${a.slug}, after ${sent} sent`);
    }
    sent += 1;
  }
  console.log(`ga-plot-added: ${validate ? 'validated' : 'sent'} ${sent} backdated plot_added event(s) to ${MEASUREMENT_ID}`);
  return sent;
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
  if (argv.includes('--backfill')) return backfill(argv, env);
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
  // From CI after a merge it never fails (counting must not fail a merge); a
  // backfill is run by hand, so it fails red when it could not do its job.
  const backfilling = process.argv.includes('--backfill');
  main().catch((e) => {
    console.log(`::${backfilling ? 'error' : 'warning'}::ga-plot-added failed: ${e.message}`);
    if (backfilling) process.exitCode = 1;
  }).finally(() => process.exit(process.exitCode ?? 0));
}
