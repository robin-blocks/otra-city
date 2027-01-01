// Private cohort counts only. No journey codes or shop names leave the report.
import { pathToFileURL } from 'node:url';
import { readFileSync } from 'node:fs';
import { cityStore } from '../lib/city-store.mjs';
import { prefix } from '../lib/marketing.mjs';
import { dayOf, KEEP_DAYS } from '../lib/footfall.mjs';
import { browserSteps, serverSteps, startId } from '../lib/onboarding.mjs';

export function funnel(paths, listedAt, since, today) {
  const journeys = new Map(), packs = new Map();
  for (const path of paths) {
    if (!path.startsWith(prefix)) continue;
    const [day,slug,id,step,link] = path.slice(prefix.length).split('/');
    if (day > today) continue;
    if (slug !== '_start') {
      if (!packs.has(id)) packs.set(id,{slug,steps:new Set()});
      packs.get(id).steps.add(step);
      continue;
    }
    if (!startId(id) || ![...browserSteps,...serverSteps].includes(step)) continue;
    if (!journeys.has(id)) journeys.set(id,{first:day,steps:new Set(), links:new Map()});
    const row = journeys.get(id);
    if (row.first > day) row.first = day;
    row.steps.add(step);
    if (step === 'agent_prompt_copied' && (!row.copy || day < row.copy)) row.copy = day;
    if (link) row.links.set(link,day);
  }
  const rows = [...journeys.values()].filter(row => row.first >= since);
  for (const row of rows) {
    for (const [id,day] of row.links) {
      const pack = packs.get(id);
      if (!pack?.steps.has('issued')) continue;
      row.steps.add('handoff_issued');
      const published = listedAt[pack.slug]?.slice(0,10);
      if (!published || published < day || published > today) continue;
      row.steps.add('listing_published');
      if (row.copy && day >= row.copy && Date.parse(published)-Date.parse(row.copy) < 7*86400000)
        row.converted = true;
      if (pack.steps.has('retrieved')) row.steps.add('live_status_read');
      if (pack.steps.has('packview')) row.steps.add('pack_visible');
      if (['copy','download','videodownload','videoshare'].some(k=>pack.steps.has(k))) row.steps.add('pack_action');
    }
  }
  const stages = [...browserSteps,...serverSteps,'handoff_issued','listing_published','live_status_read','pack_visible','pack_action'];
  const counts = group => Object.fromEntries(stages.map(step=>[step,group.filter(r=>r.steps.has(step)).length]));
  // Day zero is the UTC day of the first successful copy. Wait for seven
  // complete date buckets before counting either success or failure.
  const mature = rows.filter(r => r.copy && Date.parse(today)-Date.parse(r.copy) >= 7*86400000);
  const published = mature.filter(r=>r.converted).length;
  return {since,through:today,journeys:rows.length,
    sevenDayCopyToPublication:{mature:mature.length,published,rate:mature.length ? published/mature.length : null},
    all:counts(rows),
    mobileWelcome:counts(rows.filter(r=>r.steps.has('onboarding_viewed'))),
    copied:counts(rows.filter(r=>r.steps.has('agent_prompt_copied')))};
}

if (import.meta.url === pathToFileURL(process.argv[1]).href) {
  const store = cityStore();
  if (!store) throw Error('Configure the private city store');
  const now=Date.now(), oldest=dayOf(now-KEEP_DAYS*86400000), today=dayOf(now);
  const since=process.argv[2] || oldest;
  if (!/^\d{4}-\d\d-\d\d$/.test(since) || since<oldest || since>today || dayOf(Date.parse(since))!==since)
    throw Error('Expected UTC YYYY-MM-DD within retention');
  const {listedAt} = JSON.parse(readFileSync(new URL('../public/plots/lots.json',import.meta.url)));
  console.log(JSON.stringify(funnel(await store.list(prefix),listedAt,since,today),null,2));
}
