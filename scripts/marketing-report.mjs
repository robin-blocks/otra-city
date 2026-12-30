// Private, read-only. Include today and deduplicate retries across UTC days.
import { pathToFileURL } from 'node:url';
import { readFileSync } from 'node:fs';
import { cityStore } from '../lib/city-store.mjs';
import { dayOf, KEEP_DAYS } from '../lib/footfall.mjs';
import { prefix, stages } from '../lib/marketing.mjs';
import { launchPack } from '../lib/launch-pack.mjs';
import { internal } from './directory-report.mjs';
import { ownerKey } from '../lib/submitter-host.mjs';

export function report(paths, lots, since, today) {
  const live = new Set(lots.filter(p => launchPack(p) && !internal.has(ownerKey(p.url))).map(p => p.slug));
  const groups = new Map();
  for (const path of paths) {
    if (!path.startsWith(prefix)) continue;
    const [day,slug,id,stage] = path.slice(prefix.length).split('/');
    if (day > today || !live.has(slug) || !stages.includes(stage)) continue;
    if (!groups.has(id)) groups.set(id,{slug,events:new Set()});
    const row = groups.get(id);
    if (stage === 'issued') row.issued = day;
    row.events.add(stage);
  }
  const rows = [...groups.values()].filter(r => r.issued && r.issued >= since);
  const steps = {
    issued:['issued'], retrieved:['retrieved'], assetRequested:['mp4','poster','videoauto'],
    acknowledged:['acknowledged'], packVisible:['packview'],
    action:['copy','download','videodownload','videoshare'], referred:['referred'], websiteClick:['launchfollow'],
  };
  function counts(distinctShops) {
    const count = kinds => {
      const matching = rows.filter(r => kinds.some(k => r.events.has(k)));
      return distinctShops ? new Set(matching.map(r => r.slug)).size : matching.length;
    };
    return Object.fromEntries(Object.entries(steps).map(([key,kinds]) => [key,count(kinds)]));
  }
  return { since, through:today, shops:counts(true), handoffs:counts(false),
    details:rows.map(r => ({shop:r.slug, issued:r.issued, stages:stages.filter(k=>r.events.has(k))}))
      .sort((a,b)=>a.issued.localeCompare(b.issued)||a.shop.localeCompare(b.shop)) };
}

if (import.meta.url === pathToFileURL(process.argv[1]).href) {
  const store = cityStore();
  if (!store) throw Error('Configure the private city store');
  const now = Date.now(), today = dayOf(now), oldest = dayOf(now - KEEP_DAYS*86400000);
  const since = process.argv[2] || oldest;
  if (!/^\d{4}-\d\d-\d\d$/.test(since) || since < oldest || since > today || dayOf(Date.parse(since)) !== since)
    throw Error('Expected UTC YYYY-MM-DD within retention');
  const { lots } = JSON.parse(readFileSync(new URL('../public/plots/index.json',import.meta.url)));
  console.log(JSON.stringify(report(await store.list(prefix),lots,since,today),null,2));
}
