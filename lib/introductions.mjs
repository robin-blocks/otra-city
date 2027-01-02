// Private contact requests. A confirmed mailbox still needs operator review.
import {timingSafeEqual} from 'node:crypto';
import {launchPack} from './launch-pack.mjs';
import {dayOf} from './footfall.mjs';
import {mac,random,record,save,reserve,validEmail} from './email.mjs';

const prefix='introductions/v1/';
const day=86400000;
const accepted={status:202,message:'Check your inbox for a confirmation or management link. If you already requested one today, use the original email.'};
const invalid={status:400,message:'Invalid or expired link. Request another from the shop page.'};
const pathFor=id=>prefix+id+'.json';
const proof=(key,id,r,action)=>mac(key,['introductions',action,id,r.nonce].join('/'));
const link=(key,id,r,action)=>'https://otra.city/introductions.html#'+action+'='+id+'.'+proof(key,id,r,action);
const current=(shops,r)=>shops.some(p=>p.slug===r.slug && p.url===r.url && p.lot===r.lot && launchPack(p));

async function request({shops,key,store,send,now,ip},input){
  const shop=shops.find(p=>p.slug===input.slug);
  const email=typeof input.email==='string'?input.email.trim().toLowerCase():'';
  if(!launchPack(shop)||!validEmail(email)||input.consent!==true)
    return {status:400,message:'Choose a live shop, enter a valid email and tick the permission box.'};
  const id=mac(key,'introductions/'+shop.slug+'\n'+email);
  const path=pathFor(id);
  const {data,tag}=await record(store,path);
  const existing=data?.email && current(shops,data) ? data : null;
  if(existing?.sentAt>now-day)return accepted;
  if(!await reserve(store,key,'confirmation-limit',dayOf(now),100,ip||'unknown',email))
    return {status:429,message:'Too many requests. Please try tomorrow.'};
  const r=existing?.confirmed ? {...existing,sentAt:now} : {
    email,slug:shop.slug,url:shop.url,lot:shop.lot,nonce:random(),sentAt:now,
    via:['agent','shop'].includes(input.via)?input.via:'unknown',
  };
  try{await save(store,path,r,tag)}
  catch(e){if(e.conflict)return accepted;throw e}
  try{
    const intro=r.confirmed ? 'You already opted in. Your preferences are unchanged.' :
      'If you represent this shop, choose your preferences and confirm within 24 hours.\n'+link(key,id,r,'confirm');
    await send(email,'Open to introductions · otra.city',
      ['Shop: https://otra.city/s/'+r.slug,intro,
       'Otra checks who represents the shop before proposing matches. We share contact details only if both sides agree.',
       'Keep this email. To stop introductions and remove this request, use\n'+link(key,id,r,'stop'),
       'If you did not request this email, you can ignore it.'].join('\n\n'));
  }catch(e){
    const latest=await record(store,path);
    if(latest.data?.nonce===r.nonce && latest.data.confirmed===r.confirmed)
      await save(store,path,existing||{},latest.tag);
    throw e;
  }
  return accepted;
}

export async function introductions(ctx,input){
  if(input.action==='request')return request(ctx,input);
  const {key,store,shops,now}=ctx;
  const {action,token}=input;
  if(!['confirm','stop'].includes(action)||typeof token!=='string'||!/^[a-f0-9]{64}\.[a-f0-9]{64}$/.test(token))return invalid;
  const [id,sig]=token.split('.');
  const path=pathFor(id);
  const {data:r,tag}=await record(store,path);
  if(!r?.email||!timingSafeEqual(Buffer.from(sig),Buffer.from(proof(key,id,r,action))))return invalid;
  const stop=action==='stop';
  if(!stop){
    if(r.confirmed||now>=r.sentAt+day||!current(shops,r))return invalid;
    const {offer='',looking='',interests=[]}=input;
    if(![offer,looking].every(v=>typeof v==='string'&&v.length<=160)||
       !Array.isArray(interests)||interests.length>5||
       !interests.every(v=>['customers','integrations','collaborations','cross-promotion','feedback'].includes(v)))
      return {status:400,message:'Check your preferences and try again.'};
    Object.assign(r,{offer:offer.trim(),looking:looking.trim(),interests:[...new Set(interests)],confirmed:now});
  }
  try{await save(store,path,stop?{}:r,tag)}
  catch(e){if(!e.conflict)throw e;return {status:409,message:'This request changed. Please retry or request a fresh link.'}}
  return {status:200,message:stop?'Request removed. You can opt in again from the shop page.':
    'Email confirmed. We’ll check your connection to the shop before suggesting matches. Keep your email to stop introductions anytime.'};
}

// Each approval applies to one confirmed signup, even after a stop and rejoin.
const reviewId=(key,id,r)=>proof(key,id,r,'review');
export async function reviewContact({store,shops,key,now},id,review,decision){
  if(!/^[a-f0-9]{64}$/.test(id)||!['approve','reject'].includes(decision))throw Error('Invalid review');
  const path=pathFor(id);
  const {data:r,tag}=await record(store,path);
  if(!r?.confirmed||!current(shops,r)||review!==reviewId(key,id,r))throw Error('Request changed or unavailable');
  await save(store,path,decision==='approve'?{...r,approved:now}:{},tag);
}

// Private operator views only. Never return these records to a public client.
export async function contacts({store,shops,now,key},mode){
  if(!['cleanup','review','ready'].includes(mode))throw Error('Unknown contact view');
  const rows=[];
  for(const path of await store.list(prefix)){
    const {data:r,tag}=await record(store,path);
    if(!r?.email)continue;
    if(!current(shops,r)||(!r.confirmed&&now>=r.sentAt+day)){
      if(mode==='cleanup'){
        try{await save(store,path,{},tag)}catch(e){if(!e.conflict)throw e}
      }
      continue;
    }
    if(mode==='cleanup'||!r.confirmed||Boolean(r.approved)!==(mode==='ready'))continue;
    const id=path.slice(prefix.length,-5);
    const {nonce,...contact}=r;
    rows.push({...contact,id,review:reviewId(key,id,r),stop:link(key,id,r,'stop')});
  }
  return rows;
}
