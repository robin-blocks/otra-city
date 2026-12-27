// Count distinct shops from daily totals, including those that later left.
import { pathToFileURL } from 'node:url';
import { cityStore, readJson } from '../lib/city-store.mjs';
import { dayOf, KEEP_DAYS } from '../lib/footfall.mjs';
import { internal, publications } from './directory-report.mjs';

const DAY = 86400000;
export function launchReport(merged, summary, start) {
  const end = Date.parse(summary?.rolled_through) + DAY;
  if (!Number.isFinite(end) || !summary.days) throw Error('Missing rolled footfall totals');
  if (!Number.isFinite(start) || start < end - KEEP_DAYS * DAY || start >= end)
    throw Error('Provide the rollout timestamp inside the retained, rolled window');
  const cohort = [...merged].map(([key, at]) => {
    const [owner, slug] = JSON.parse(key);
    return { owner, slug, at };
  }).filter(p => p.at >= start && p.at < end && p.owner && !internal.has(p.owner))
    .sort((a,b) => a.at - b.at).slice(0, 20);
  const stages = ['packview','copyfailed','videostart','videoready','videodownload','videofailed','groupview','groupcopy','groupopen','groupvisit','groupfollow','facebookvisit','facebookfollow','linkedinvisit','linkedinfollow'];
  const counts = { cohort: cohort.length, mature: 0, download: 0, copy: 0, used: 0,
    referred: 0, usedAndReferred: 0, launchfollow: 0, followedDays2to7: 0 };
  for (const k of stages) counts[k] = 0;
  for (const { slug, at } of cohort) {
    if (at + 7 * DAY > end) continue;
    counts.mature++;
    const days = Array.from({length:7}, (_,i) => summary.days[dayOf(at + i*DAY)]?.[slug]);
    for (const kind of ['download','copy','referred','launchfollow',...stages]) {
      if (days.some(d => d?.[kind])) counts[kind]++;
    }
    if (days.some(d => d?.download || d?.copy || d?.videodownload)) {
      counts.used++;
      if (days.some(d => d?.referred)) counts.usedAndReferred++;
    }
    if (days.slice(1).some(d => d?.followed)) counts.followedDays2to7++;
  }
  return { through: summary.rolled_through, ...counts };
}

if (import.meta.url === pathToFileURL(process.argv[1]).href) {
  const summary = await readJson(cityStore(), 'visits/days.json');
  console.log(JSON.stringify(launchReport(publications(), summary, Date.parse(process.argv[2])), null, 2));
}
