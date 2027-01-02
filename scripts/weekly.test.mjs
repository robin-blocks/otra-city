import {introductions,contacts,reviewContact} from '../lib/introductions.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {cityStore} from '../lib/city-store.mjs';
import {handoffReport} from './handoff-report.mjs';
import {register,change,sweep,attributionPrefix} from '../lib/weekly.mjs';

const input={email:'test@example.org',slug:'demo',consent:true};
const monday=Date.parse('2026-12-28');
async function setup(t){
  const dir=mkdtempSync(tmpdir()+'/weekly-');
  process.env.CITY_STORE_DIR=dir;
  const store=cityStore();
  delete process.env.CITY_STORE_DIR;
  t.after(()=>rmSync(dir,{recursive:true,force:true}));
  await store.writeIfMatch('visits/days.json',JSON.stringify({rolled_through:'2026-12-27',days:{
    '2026-12-20':{demo:{passed:20}},'2026-12-21':{demo:{passed:3,opened:1}},
    '2026-12-27':{demo:{passed:5,followed:2}},'2026-12-28':{demo:{passed:20}}
  }}),null);
  const mail=[];
  return {store,key:'test',now:monday-3600000,shops:[{slug:'demo',url:'https://example.org',name:'Demo',lot:'demo',address:'12 Road'}],
    mail,send:async(to,subject,text)=>mail.push({to,subject,text,token:text.match(/#\w+=([a-f0-9.]+)/)[1]})};
}
test('requires opt-in, active listing and a valid mailbox confirmation',async t=>{
  const ctx=await setup(t);
  for(const bad of [{consent:false},{email:'a@b.com\nCc:bad'},{slug:'missing'}])
    assert.equal((await register(ctx,{...input,...bad})).status,400);
  await Promise.all([register(ctx,input),register(ctx,input)]);
  assert.equal(ctx.mail.length,1);
  const {token}=ctx.mail[0];
  assert.equal((await change(ctx,{action:'unsubscribe',token})).status,400);
  ctx.now=monday;
  assert.equal((await sweep(ctx)).sent,0);
  ctx.now+=86400000;
  assert.equal((await change(ctx,{action:'confirm',token})).status,400);
  assert.equal((await sweep(ctx)).expired,1);
});
test('one complete week per confirmed shop, then remove address',async t=>{
  const ctx=await setup(t);
  await register(ctx,input);
  const confirm={action:'confirm',token:ctx.mail[0].token};
  assert.equal((await change(ctx,confirm)).status,200);
  await sweep(ctx);
  ctx.now=monday;
  await Promise.all([sweep(ctx),sweep(ctx)]);
  await sweep(ctx);
  assert.equal(ctx.mail.length,2);
  assert.match(ctx.mail[1].text,/Walk-bys   8\nShop opens   1\nWebsite clicks   2/);
  assert.equal((await change(ctx,{action:'unsubscribe',token:ctx.mail[1].token})).status,200);
  assert.equal((await change(ctx,confirm)).status,400);
  assert.equal(await ctx.store.read((await ctx.store.list('reports/shops/'))[0]),'{}');
  await register(ctx,input);
  assert.equal((await change(ctx,confirm)).status,400);
});
test('cap confirmation requests per source and allow retry after provider failure',async t=>{
  const ctx=await setup(t);
  await assert.rejects(register({...ctx,send:async()=>{throw Error('offline')}},input));
  await register(ctx,input);
  for(let i=0;i<9;i++) assert.equal((await register(ctx,{...input,email:i+input.email})).status,i===8?429:202);
  assert.equal(ctx.mail.length,9);
});

const totals=async ctx=>JSON.parse(await ctx.store.read(attributionPrefix+'demo.json'));

test('original via survives retries, concurrent confirmations, unsubscribe and a later signup',async t=>{
  const ctx=await setup(t);
  for(const [email,via] of [['a@b.co','agent'],['b@b.co','shop'],['c@b.co','not-an-email-tag']]){
    await register(ctx,{...input,email,via});
    await register(ctx,{...input,email,via:'shop'});
  }
  assert.equal(await totals(ctx),null);
  const first=ctx.now;
  await Promise.all([...ctx.mail,ctx.mail[0]].map(({token})=>change(ctx,{action:'confirm',token})));
  const expected={agent:first,shop:first,unknown:first};
  assert.deepEqual(await totals(ctx),expected);
  ctx.now=monday;
  await sweep(ctx);
  await change(ctx,{action:'unsubscribe',token:ctx.mail.find(m=>m.to==='a@b.co'&&m.text.includes('#unsubscribe')).token});
  await register(ctx,{...input,email:'a@b.co',via:'agent'});
  await change(ctx,{action:'confirm',token:ctx.mail.at(-1).token});
  assert.deepEqual(await totals(ctx),expected);
});

test('failed rollup never blocks confirmation or unsubscribe and sweep repairs it',async t=>{
  const ctx=await setup(t);
  const offline={...ctx,store:{...ctx.store,writeIfMatch:(path,...args)=>{
    if(path.startsWith(attributionPrefix))throw Error('offline');
    return ctx.store.writeIfMatch(path,...args);
  }}};
  await register(ctx,{...input,via:'agent'});
  const first=ctx.now;
  assert.equal((await change(offline,{action:'confirm',token:ctx.mail[0].token})).status,200);
  ctx.now=monday;
  offline.now=monday; await sweep(offline);
  assert.equal((await change(offline,{action:'unsubscribe',token:ctx.mail[1].token})).status,200);
  const path=(await ctx.store.list('reports/shops/'))[0];
  assert.deepEqual(Object.keys(JSON.parse(await ctx.store.read(path))),['pendingAttribution']);
  await sweep(ctx);
  assert.deepEqual(await totals(ctx),{agent:first});
  assert.equal(await ctx.store.read(path),'{}');
});

test('handoff cohort freezes eligibility, caps at 40 and uses exact seven-day windows',async t=>{
  const ctx=await setup(t), shop=ctx.shops[0], end=monday+7*86400000;
  const history=[{at:monday-1,lots:[{...shop,slug:'old'}]},
    {at:monday,lots:[{...shop,slug:'notice',notice:true},{...shop,slug:'old'},shop]},
    {at:monday+1,lots:[{...shop,slug:'notice'},...Array.from({length:42},(_,i)=>({...shop,slug:'test'+i}))]}];
  await ctx.store.write(attributionPrefix+'demo.json',JSON.stringify({agent:monday,shop:end-1,unknown:end}));
  const run=now=>handoffReport(ctx.store,monday,now,history);
  assert.equal((await run(end-1)).agentRate,null);
  const r=await run(end);
  assert.deepEqual([r.cohort,r.mature,r.pending,r.agent,r.shop,r.unknown,r.any],[40,1,39,1,1,0,1]);
  assert.equal((await run(end+1)).agentRate,1/40);
});

const requestIntro={...input,action:'request',via:'agent'};
const stopToken=ctx=>ctx.mail[0].text.match(/#stop=([a-f0-9.]+)/)[1];

test('introductions are separate, require permission, confirmation and private review, and can be stopped',async t=>{
  const ctx=await setup(t);
  for(const bad of [{consent:false},{email:'oops'},{slug:'missing'}])
    assert.equal((await introductions(ctx,{...requestIntro,...bad})).status,400);
  await Promise.all([introductions(ctx,requestIntro),introductions(ctx,requestIntro)]);
  assert.equal(ctx.mail.length,1);
  const token=ctx.mail[0].token;
  assert.deepEqual(await contacts(ctx,'review'),[]);
  assert.equal((await change(ctx,{action:'confirm',token})).status,400);
  assert.equal((await introductions(ctx,{action:'stop',token})).status,400);
  const confirm={action:'confirm',token,interests:['feedback'],offer:'Help',looking:'Founders'};
  for(const bad of [{interests:['other']},{offer:'x'.repeat(161)}])
    assert.equal((await introductions(ctx,{...confirm,...bad})).status,400);
  assert.equal((await introductions(ctx,confirm)).status,200);
  assert.equal((await introductions(ctx,{...confirm,offer:'overwrite'})).status,400);
  assert.deepEqual(await contacts(ctx,'ready'),[]);
  const [r]=await contacts(ctx,'review');
  assert.deepEqual([r.offer,r.looking,r.interests,r.via,r.email],['Help','Founders',['feedback'],'agent',input.email]);
  await reviewContact(ctx,r.id,r.review,'approve');
  assert.equal((await contacts(ctx,'ready')).length,1);
  assert.deepEqual(await ctx.store.list('reports/shops/'),[]);
  ctx.now+=86400001;
  await introductions(ctx,requestIntro);
  assert.doesNotMatch(ctx.mail[1].text,/#confirm=/);
  assert.equal((await introductions(ctx,{action:'stop',token:stopToken(ctx)})).status,200);
  assert.deepEqual(await contacts(ctx,'ready'),[]);
  assert.equal(await ctx.store.read('introductions/v1/'+r.id+'.json'),'{}');
  await introductions(ctx,requestIntro);
  await introductions(ctx,{action:'confirm',token:ctx.mail[2].token});
  await assert.rejects(reviewContact(ctx,r.id,r.review,'approve'));
  assert.equal((await introductions(ctx,{action:'stop',token:stopToken(ctx)})).status,400);
  const [fresh]=await contacts(ctx,'review');
  await reviewContact(ctx,fresh.id,fresh.review,'reject');
  assert.deepEqual(await contacts(ctx,'review'),[]);
});

test('introductions handle delivery failures, expiry and shop changes',async t=>{
  const ctx=await setup(t);
  await assert.rejects(introductions({...ctx,send:async()=>{throw Error('offline')}},requestIntro));
  await introductions(ctx,requestIntro);
  const confirm={action:'confirm',token:ctx.mail[0].token};
  ctx.now+=86400000;
  assert.equal((await introductions(ctx,confirm)).status,400);
  await contacts(ctx,'cleanup');
  const [path]=await ctx.store.list('introductions/');
  assert.equal(await ctx.store.read(path),'{}');
  await introductions(ctx,requestIntro);
  await introductions(ctx,{action:'confirm',token:ctx.mail[1].token});
  ctx.shops[0].url='https://other.example';
  assert.deepEqual(await contacts(ctx,'review'),[]);
  await contacts(ctx,'cleanup');
  assert.equal(await ctx.store.read(path),'{}');
});
