import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import status from '../api/plot-status.mjs';
import footfall from '../api/footfall.mjs';
import { cityStore } from '../lib/city-store.mjs';
import { mark, prefix, pruneMarketing, issueHandoff, verify } from '../lib/marketing.mjs';
import { report } from './marketing-report.mjs';

test('submission through live pack, optional receipt, browser and referral', async t => {
  const dir = mkdtempSync(join(tmpdir(),'otra-pack-'));
  process.env.CITY_STORE_DIR = dir;
  t.after(()=>{ delete process.env.CITY_STORE_DIR; rmSync(dir,{recursive:true,force:true}); });
  const store = cityStore();
  const slug = 'tester';
  const lot = {slug,lot:'test-1',address:'1 Test',name:'Demo',url:'https://demo.tools',
    poster:'/posters/tester-abc.webp',reel:'/openings/tester-0123456789ab.mp4'};
  const manifest = {lots:[]};
  t.mock.method(globalThis,'fetch',async url=>Response.json(String(url).endsWith('index.json')?manifest:lot));
  async function send(handler,url,method='GET',ua='Mozilla') {
    const headers = {};
    let body;
    const res = {setHeader(k,v){headers[k]=v},end(s){body=s}};
    await handler({url,method,headers:{host:'fixture.invalid','user-agent':ua}},res,{store,manifest});
    return {code:res.statusCode,headers,data:body && JSON.parse(body)};
  }
  const issued = await issueHandoff(store,slug);
  const url = new URL(issued.url);
  const token = url.searchParams.get('handoff');
  const id = verify(slug,token,'agent');
  assert.ok(id);
  assert.equal(verify('another',token,'agent'),null);
  assert.equal(verify(slug,token,'owner'),null);
  url.searchParams.set('slug',slug);
  assert.equal(verify(slug,issued.share,'share'),id);
  assert.equal((await send(status,url)).data.owner_handoff,null);
  manifest.lots.push(lot);
  assert.equal((await send(status,'/?slug=tester')).data.owner_handoff.acknowledge_url,undefined);
  assert.equal((await store.list(prefix)).length,1);
  const first = (await send(status,url)).data;
  const owner = first.owner_handoff;
  assert.equal((await send(status,url)).data.owner_handoff.launch,owner.launch);
  assert.equal((await store.list(prefix)).length,2);
  assert.equal((await send(footfall,owner.video.mp4,'HEAD')).code,307);
  assert.equal((await send(footfall,owner.poster,'GET','Slackbot')).code,307);
  assert.equal((await send(footfall,owner.acknowledge_url)).code,405);
  assert.equal((await store.list(prefix)).length,2);
  assert.equal((await send(footfall,owner.video.mp4,'GET','curl')).headers.location,'https://otra.city'+lot.reel);
  assert.equal((await send(footfall,owner.poster)).headers.location,'https://otra.city'+lot.poster);
  assert.equal((await send(footfall,owner.acknowledge_url,'POST','python')).code,204);
  const tags = new URL(owner.launch).searchParams;
  const share = tags.get('viaPack');
  assert.ok(share && tags.get('pack'));
  for (const text of [owner.caption, owner.video.caption, owner.facebook_caption,owner.facebook_group.text,first.launch_pack.linkedin_post.text]) {
    assert.ok(text.endsWith('viaPack='+share));
    assert.ok(!text.includes(token));
  }
  const beacon = (kind,tag,ua)=>send(footfall,'/?slug=tester&kind='+kind+'&pack='+tag,'POST',ua);
  await beacon('copy',share);
  await beacon('copy',tags.get('pack'),'crawler');
  await beacon('videoauto',tags.get('pack'));
  const read = async()=>report(await store.list(prefix),manifest.lots,'2000-01-01','2099-01-01');
  assert.equal((await read()).shops.action,0);
  for(const kind of ['copy','packview','videodownload']) await beacon(kind,tags.get('pack'));
  for(const kind of ['referred','launchfollow']) await beacon(kind,share);
  await mark(store,slug,id,'retrieved',Date.now()-86400000);
  await mark(store,slug,'00000000000000000000','issued');
  const out = await read();
  assert.deepEqual(out.shops,{issued:1,retrieved:1,assetRequested:1,acknowledged:1,packVisible:1,action:1,referred:1,websiteClick:1});
  assert.equal(out.handoffs.issued,2);
  assert.equal(out.handoffs.retrieved,1);
  assert.ok(!JSON.stringify(out).includes(id));
  await pruneMarketing(store,Date.now()+37*86400000);
  assert.deepEqual(await store.list(prefix),[]);
});
