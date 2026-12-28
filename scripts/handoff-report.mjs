// Run on full, up-to-date main history. Cohort membership is frozen at
// first appearance in the published manifest, even if a shop later leaves.
import {execFileSync} from 'node:child_process';
import {pathToFileURL} from 'node:url';
import {cityStore} from '../lib/city-store.mjs';
import {attributionPrefix} from '../lib/weekly.mjs';
import {launchPack} from '../lib/launch-pack.mjs';
import {ownerKey} from '../lib/submitter-host.mjs';
import {internal} from './directory-report.mjs';

const week=7*86400000;
function* manifests() {
  const git=(...args)=>execFileSync('git',args,{encoding:'utf8',maxBuffer:16*1024*1024}).trim();
  if(git('rev-parse','--is-shallow-repository')==='true')throw Error('Full main history required');
  const file='public/plots/index.json';
  const log=git('log','--first-parent','--reverse','--format=%ct %H','HEAD','--',file);
  for(const line of log.split('\n')){
    const [seconds,commit]=line.split(' ');
    const at=Number(seconds)*1000;
    yield {at,lots:JSON.parse(git('show',commit+':'+file)).lots};
  }
}

export function firstShops(history,start,now){
  const seen=new Set(), cohort=[];
  for(const {at,lots} of history){
    if(at>now)continue;
    for(const p of lots){
      if(seen.has(p.slug))continue;
      seen.add(p.slug);
      if(at<start || !launchPack(p) || internal.has(ownerKey(p.url)))continue;
      cohort.push({slug:p.slug,at});
      if(cohort.length===40)return cohort;
    }
  }
  return cohort;
}

export async function handoffReport(store,start,now,history=manifests()){
  if(!Number.isFinite(start)||!Number.isFinite(now)||start>now)throw Error('Expected rollout ISO time and optional later as-of ISO time');
  if(!store)throw Error('Configure the private city store');
  const cohort=firstShops(history,start,now);
  const counts={agent:0,shop:0,unknown:0,any:0};
  const mature=cohort.filter(p=>p.at+week<=now);
  for(const {slug,at} of mature){
    const row=await store.readVersioned(attributionPrefix+slug+'.json');
    if(!row)continue;
    const times=JSON.parse(row.text);
    let any=false;
    for(const source of ['agent','shop','unknown']){
      if(times[source]>=at && times[source]<at+week){
        counts[source]++;
        any=true;
      }
    }
    if(any)counts.any++;
  }
  return {rollout:new Date(start).toISOString(),asOf:new Date(now).toISOString(),
    cohort:cohort.length,mature:mature.length,pending:cohort.length-mature.length,...counts,
    agentRate:mature.length?counts.agent/mature.length:null,
    decision:mature.length<40?'incomplete':counts.agent>=4?'retain':counts.agent?'inspect five handoffs':'verify delivery'};
}

if(import.meta.url===pathToFileURL(process.argv[1]).href){
  const now=process.argv[3]?Date.parse(process.argv[3]):Date.now();
  console.log(JSON.stringify(await handoffReport(cityStore(),Date.parse(process.argv[2]),now),null,2));
}
