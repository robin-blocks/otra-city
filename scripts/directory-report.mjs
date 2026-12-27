// Read JSONL from telemetry --raw. Keep project URLs and source text private.
import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';
import { ownerKey } from '../lib/submitter-host.mjs';

const DAY = 86400000;
export const internal = new Set(['otra.city', 'promptfrenzy.com', 'promptfrenzy.dev', '4dgsx.com', 'tiny.stream', 'example.com', 'localhost']);
const key = (owner, slug) => JSON.stringify([owner, slug]);
const project = p => key(ownerKey(p.url), p.slug);

export function publications() {
  const git = (...args) => execFileSync('git', args, { encoding: 'utf8' });
  if (git('rev-parse', '--is-shallow-repository').trim() === 'true') throw Error('Full main history required');
  const log = git('log', '--reverse', '--format=%ct', '--raw', '--no-abbrev', '--diff-filter=A', 'HEAD', '--', 'public/plots/*/plot.json');
  const merged = new Map();
  let at;
  for (const line of log.split('\n')) {
    if (/^\d+$/.test(line)) at = Number(line) * 1000;
    if (!line.startsWith(':')) continue;
    const p = JSON.parse(git('cat-file', 'blob', line.split(' ')[3]));
    if (p.url && !merged.has(project(p))) merged.set(project(p), at);
  }
  return merged;
}

function channel(rows) {
  const tag = rows.find(r => r.ref)?.ref;
  if (tag) return ['tracert.site', 'promptfrenzy.com', 'facebook', 'linkedin', 'facebook.com', 'linkedin.com'].includes(tag) ? 'tag ' + tag : 'other tag';
  const source = rows.find(r => r.outcome === 'accepted')?.discovery_source
    || rows.find(r => r.discovery_source)?.discovery_source;
  if (!source) return 'unknown';
  if (/^ref:/.test(source)) return 'legacy or unverified prefix';
  if (/prompt\s*frenzy/i.test(source)) return 'reported Prompt Frenzy';
  if (/tracert/i.test(source)) return 'reported Tracert';
  return 'other report';
}
const automatic = r => r.caller?.['user-agent']?.startsWith('otra-city-pending/');
const real = r => ['accepted', 'pending'].includes(r.outcome) || (r.outcome === 'rejected' && r.requested_dry === false);

export function report(rows, merged, lots, since, until, now) {
  const inRange = t => t >= since && t < until && t <= now;
  const ownerAttempts = new Set();
  const seen = new Set(), groups = new Map(), owners = new Map();
  const registry = new Set(lots.filter(p => p.name !== 'Listing withdrawn').map(project));
  const channels = {};
  let reads = 0, duplicates = 0, unidentified = 0;
  for (const r of rows.sort((a,b) => Date.parse(a.at) - Date.parse(b.at))) {
    const t = Date.parse(r.at);
    if (!(t <= now) || !['otra.city','www.otra.city'].includes(r.request?.host)) continue;
    const id = r.request.request_id;
    if (id && seen.has(id)) { if (inRange(t)) duplicates++; continue; }
    if (id) seen.add(id);
    if (r.outcome === 'contract') { if (inRange(t)) reads++; continue; }
    if (!['accepted','accepted-dry','pending','pending-dry','rejected'].includes(r.outcome)) continue;
    if (internal.has(r.owner) || r.caller?.['user-agent']?.startsWith('otra-city-api-check/')) continue;
    if (r.owner && inRange(t) && !automatic(r)) ownerAttempts.add(r.owner);
    if (!r.owner || !r.slug) { if (inRange(t)) unidentified++; continue; }
    const k = key(r.owner,r.slug);
    if (!groups.has(k)) groups.set(k, []);
    groups.get(k).push(r);
  }
  const totals = { projects:0, dryOnly:0, unknownIntent:0, real:0, held:0, openHolds:0,
    published:0, currentlyListed:0, edited:0, mature14:0, publishedIn14:0 };
  const attempted = new Set();
  for (const [k, all] of groups) {
    const user = all.filter(r => !automatic(r));
    if (!user.length) continue;
    const owner = user[0].owner, at = merged.get(k);
    if (!owners.has(owner)) owners.set(owner, { first:Infinity, last:0, count:0 });
    const o = owners.get(owner);
    o.last = Math.max(o.last, Date.parse(user.at(-1).at));
    if (at <= now && at >= Date.parse(user[0].at)) { o.first = Math.min(o.first,at); o.count++; }
    if (!inRange(Date.parse(user[0].at))) continue;
    attempted.add(owner);
    totals.projects++;
    const bucket = channels[channel(all.filter(r => !at || Date.parse(r.at) <= at))] ??= { projects:0, real:0, published:0, mature14:0, publishedIn14:0 };
    bucket.projects++;
    const first = user.find(real);
    if (!first) {
      if (user.every(r => r.outcome.endsWith('-dry') || r.requested_dry)) totals.dryOnly++;
      else totals.unknownIntent++;
      continue;
    }
    const start = Date.parse(first.at), deadline = start + 14*DAY;
    const hold = user.find(r => r.outcome === 'pending');
    if (hold) {
      totals.held++;
      // Before expiry was logged, approximate the rollout by the merge time.
      const limit = hold.at >= '2026-12-21T20:05:28.000Z' ? 30 : 14;
      const expires = Date.parse(hold.hold_expires) || Date.parse(hold.at) + limit*DAY;
      if (at == null && now < expires && !all.some(r => r.outcome === 'accepted')) totals.openHolds++;
    }
    const published = at >= start && at <= now;
    for (const count of [totals,bucket]) {
      count.real++;
      if (published) count.published++;
      if (deadline <= now) {
        count.mature14++;
        if (published && at <= deadline) count.publishedIn14++;
      }
    }
    if (published && registry.has(k)) totals.currentlyListed++;
    if (published && user.some(r => r.outcome === 'accepted' && r.mode === 'update' && Date.parse(r.at) > at)) totals.edited++;
  }
  const cohort = [...owners.values()].filter(o => inRange(o.first));
  const eligible = cohort.filter(o => o.first + 7*DAY <= now);
  return { contractReads:reads, duplicateDeliveries:duplicates, unidentifiedAttempts:unidentified,
    totals, channels, owners:{ attempted:ownerAttempts.size, withProject:attempted.size, firstPublished:cohort.length,
      multipleProjects:cohort.filter(o=>o.count>1).length, eligible7:eligible.length,
      submittedAgainAfter7:eligible.filter(o=>o.last>=o.first+7*DAY).length } };
}

if (import.meta.url === pathToFileURL(process.argv[1]).href) {
  const [from='2026-09-06', to='9999-12-31', cutoff=new Date().toISOString()] = process.argv.slice(2);
  const [since,until,now] = [from,to,cutoff].map(Date.parse);
  if (!(since < until && since <= now)) throw Error('Use YYYY-MM-DD start, exclusive end, and optional observation cutoff');
  const rows = readFileSync(0,'utf8').split('\n').filter(Boolean).map(line=>JSON.parse(line));
  if (!rows.length) throw Error('Pipe the full telemetry --raw export to this report');
  const { lots } = JSON.parse(readFileSync('public/plots/index.json'));
  console.log(JSON.stringify({ from,to,cutoff, ...report(rows,publications(),lots,since,until,now) },null,2));
}
