import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {cityStore} from '../lib/city-store.mjs';
import {register,change,sweep} from '../lib/weekly.mjs';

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
