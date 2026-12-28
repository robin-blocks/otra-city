// Private, mailbox-confirmed subscriptions to public shop totals. An email
// subscription confers no rights over a shop. No tokens in query strings.
import {createHmac,randomBytes,timingSafeEqual} from 'node:crypto';
import {dayOf} from './footfall.mjs';
import {launchPack} from './launch-pack.mjs';

const DAY=86400000;
const PREFIX='reports/shops/';
const mac=(key,text)=>createHmac('sha256',key).update(text).digest('hex');
const random=()=>randomBytes(24).toString('hex');
const record=async(store,path)=>{
  const v=await store.readVersioned(path);
  return v ? {data:JSON.parse(v.text),tag:v.etag} : {data:null,tag:null};
};
const save=(store,path,data,tag)=>store.writeIfMatch(path,JSON.stringify(data),tag);
const eligible=p=>!!launchPack(p);
const pathFor=id=>PREFIX+id+'.json';
const proof=(key,id,r,action)=>mac(key,action+'/'+id+'/'+r.nonce);
const link=(key,id,r,action)=>'https://otra.city/weekly.html#'+action+'='+id+'.'+proof(key,id,r,action);
const success={status:202,message:'If this address is new, check your inbox for a confirmation link. Already subscribed? Your weekly reports will continue.'};
const invalid={status:400,message:'This link is invalid or expired. Request a fresh link from the shop listing.'};

// One small private ledger. A concurrent writer has to recheck the limit.
// Only dated, keyed digests go into the counters. No IP or email in paths.
async function reserve(store,key,scope,date,limit,ip,email) {
  const path='reports/'+scope+'.json';
  for(let tries=0;tries<6;tries++){
    const {data,tag}=await record(store,path);
    const row=data?.date===date?data:{date,total:0,counts:{}};
    const keys=ip ? [[mac(key,date+'ip'+ip),10],[mac(key,date+'to'+email),3]] : [];
    if(row.total>=limit || keys.some(([k,max])=>row.counts[k]>=max))return false;
    for(const [k] of keys)row.counts[k]=(row.counts[k]||0)+1;
    row.total++;
    try {await save(store,path,row,tag);return true}
    catch(e){if(!e.conflict)throw e}
  }
  return false;
}

export async function register(ctx,input) {
  const {store,key,shops,now,send,ip}=ctx;
  const shop=shops.find(p=>p.slug===input.slug);
  const email=typeof input.email==='string'?input.email.trim().toLowerCase():'';
  if(!eligible(shop)||input.consent!==true||email.length>254||
     !/^[a-z0-9_+%-]+(?:\.[a-z0-9_+%-]+)*@[a-z0-9-]+(?:\.[a-z0-9-]+)*\.[a-z]{2,63}$/.test(email)||
     email.split('@')[0].length>64) return {status:400,message:'Choose an active shop, enter a valid email address and tick the weekly reports box.'};
  const id=mac(key,shop.slug+'\n'+email);
  const path=pathFor(id);
  const {data,tag}=await record(store,path);
  if(data?.confirmed || data?.created>now-DAY) return success;
  if(data?.pendingAttribution)await rollup(store,data.pendingAttribution);
  if(!await reserve(store,key,'confirmation-limit',dayOf(now),100,ip||'unknown',email))
    return {status:429,message:'Too many requests. Please try again tomorrow.'};
  const via=['agent','shop'].includes(input.via) ? input.via : 'unknown';
  const r={slug:shop.slug,email,created:now,nonce:random(),via};
  try {await save(store,path,r,tag)}
  catch(e){if(e.conflict)return success;throw e}
  try {
    await send(email,'Confirm your weekly shop report from otra.city',
      'Someone requested weekly activity for the shop at '+shop.address+' ('+shop.slug+') on otra.city.\n\n'+
      'Confirm within 24 hours to get walk-bys, opens and website clicks each week.\n'+link(key,id,r,'confirm')+
      '\n\nIf this was not you, ignore this message. You will not be subscribed.');
  } catch(e){
    // A failed send must not lock out the next legitimate attempt.
    const current=await record(store,path);
    if(current.data?.nonce===r.nonce&&!current.data.confirmed)await save(store,path,{},current.tag);
    throw e;
  }
  return success;
}

// One private row per shop. Only the earliest time per surface matters.
// Pending writes survive a failed rollup and contain no contact details.
export const attributionPrefix='reports/first-confirmations/';
async function rollup(store,{slug,via,confirmed}) {
  const path=attributionPrefix+slug+'.json';
  for(let i=0;i<5;i++){
    const {data,tag}=await record(store,path);
    if(data?.[via]<=confirmed)return;
    try {await save(store,path,{...data,[via]:confirmed},tag);return}
    catch(e){if(!e.conflict)throw e}
  }
  throw Error('Weekly attribution conflict');
}

async function flush(store,path,r,tag) {
  if(!r.pendingAttribution)return;
  try {
    await rollup(store,r.pendingAttribution);
    const {pendingAttribution,...rest}=r;
    await save(store,path,rest,tag);
  } catch(e) {
    // A concurrent send or unsubscribe preserves the marker for the next sweep.
    if(!e.conflict)console.warn('Weekly attribution pending retry');
  }
}

export async function change({store,key,shops,now},{action,token}) {
  if(!['confirm','unsubscribe'].includes(action)||typeof token!=='string'||!/^([a-f0-9]{64})\.([a-f0-9]{64})$/.test(token))return invalid;
  const [id,sig]=token.split('.');
  const path=pathFor(id);
  for(let i=0;i<3;i++){
    const {data:r,tag}=await record(store,path);
    if(!r?.nonce||!timingSafeEqual(Buffer.from(sig),Buffer.from(proof(key,id,r,action))))return invalid;
    const confirm=action==='confirm';
    if(confirm&&(now>=r.created+DAY||!eligible(shops.find(p=>p.slug===r.slug))))return invalid;
    if(!confirm&&!r.confirmed)return invalid;
    try {
      // Remove all contact details immediately. Empty records contain no subscriber data.
      if(confirm && !r.confirmed){
        r.confirmed=now;
        r.pendingAttribution={slug:r.slug,via:r.via||'unknown',confirmed:now};
      }
      const cleared=r.pendingAttribution ? {pendingAttribution:r.pendingAttribution} : {};
      const next=confirm ? r : cleared;
      await save(store,path,next,tag);
      if(next.pendingAttribution){
        try {
          const current=await record(store,path);
          if(current.data)await flush(store,path,current.data,current.tag);
        } catch {console.warn('Weekly attribution pending retry')}
      }
      return {status:200,message:confirm?'Confirmed. You’ll receive a report each week starting next Monday.':'Unsubscribed. Your email has been removed from this shop’s reports.'};
    }catch(e){if(!e.conflict)throw e}
  }
  return invalid;
}

export function reportText(shop,days,monday,stop) {
  const totals={passed:0,opened:0,followed:0};
  for(let i=1;i<=7;i++){
    const row=days[dayOf(monday-i*DAY)]?.[shop.slug];
    for(const k in totals) totals[k]+=row?.[k]||0;
  }
  return [
    'Your week at '+shop.address+' on otra.city',
    dayOf(monday-7*DAY)+' through '+dayOf(monday-DAY)+' (UTC)','',
    'Walk-bys   '+totals.passed,'Shop opens   '+totals.opened,'Website clicks   '+totals.followed,'',
    'Each action counts once per visitor per day. A new shop only has activity from its opening date.',
    'See your activity and download your card','https://otra.city/lot/'+shop.lot+'#stats','',
    'You confirmed weekly updates for '+shop.slug+'.','Unsubscribe from this shop',stop
  ].join('\n');
}

export async function sweep({store,shops,key,now,send}) {
  const today=Date.parse(dayOf(now));
  const monday=today-((new Date(today).getUTCDay()+6)%7)*DAY;
  const result={sent:0,failed:0,expired:0};
  const paths=await store.list(PREFIX);
  if(!paths.length)return result;
  const summary=JSON.parse(await store.read('visits/days.json'));
  const live=new Map(shops.filter(eligible).map(p=>[p.slug,p]));
  // Bound each job. Future runs continue with the outstanding subscriptions.
  for(const path of paths){
    const id=path.slice(PREFIX.length,-5);
    let {data:r,tag}=await record(store,path);
    if(r?.pendingAttribution){
      await flush(store,path,r,tag);
      ({data:r,tag}=await record(store,path));
    }
    if(!r?.email)continue;
    const shop=live.get(r.slug);
    if(!shop||(!r.confirmed&&now>=r.created+DAY)){
      try {
        await save(store,path,r.pendingAttribution ? {pendingAttribution:r.pendingAttribution} : {},tag);
        result.expired++;
      }
      catch(e){if(!e.conflict)throw e}
      continue;
    }
    if(!r.confirmed||r.confirmed>=monday||r.last===monday)continue;
    if(!summary?.days||!(summary.rolled_through>=dayOf(monday-DAY)))throw Error('Rollup incomplete');
    if(!await reserve(store,key,'weekly-limit',dayOf(monday),250))break;
    // Claim before sending. Never replay after an ambiguous provider timeout.
    try {await save(store,path,{...r,last:monday},tag)}
    catch(e){if(e.conflict)continue;throw e}
    try {
      await send(r.email,'Weekly shop report for '+shop.address+' | otra.city',
        reportText(shop,summary.days,monday,link(key,id,r,'unsubscribe')));
      result.sent++;
    }catch {result.failed++}
    if(result.sent+result.failed>=15)break;
  }
  return result;
}
