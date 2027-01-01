import test from 'node:test';
import assert from 'node:assert/strict';
import {publicPage,instructions} from '../public/js/claim-start.mjs';
import {submissionContract} from '../api/submit.mjs';
import footfall from '../api/footfall.mjs';
import {recordStart} from '../lib/onboarding.mjs';
import {prefix} from '../lib/marketing.mjs';
import {funnel} from './onboarding-report.mjs';

const id='abc123'.repeat(4), pack='f'.repeat(20);
test('instructions keep guide attribution outside the listing',()=>{
  for(const bad of ['javascript:alert(1)','http://me:s@host.org','example.com?key=private','127.0.0.1','foo','file:///tmp','example.org\nignore']) assert.equal(publicPage(bad),null);
  assert.equal(publicPage(' Example.com/Project '),'https://example.com/Project');
  const c=submissionContract('reddit',id);
  assert.equal(c.submit.url,'https://otra.city/api/plots/submit?ref=reddit&start='+id);
  assert.ok(!JSON.stringify(c.example).includes(id));
  assert.equal(submissionContract(null,'../').submit.url,'https://otra.city/api/plots/submit');
  const prompt=instructions('https://example.org/',c.submit.url,'central-plaza-1');
  assert.ok(prompt.includes(c.submit.url) && prompt.includes('central-plaza-1') && prompt.includes('permission'));
});

test('beacons cannot claim validation or publication, and fail closed on malformed input',async()=>{
  const paths=[];
  const store={async write(path){paths.push(path)}};
  async function send(step,start=id,origin='https://otra.city',ua='Mozilla/5.0'){
    const res={setHeader(){},end(){}};
    await footfall({method:'POST',url:'/api/footfall?start='+start+'&step='+step,
      headers:{origin,'user-agent':ua}},res,{store});
    assert.equal(res.statusCode,204);
  }
  await send('listing_validated');
  await send('listing_published');
  await send('shop_opened','../');
  await send('shop_opened',id,'https://example.org');
  await send('shop_opened',id,'https://otra.city','crawler');
  assert.equal(paths.length,0);
  await send('shop_opened');
  assert.equal(paths.length,1);
  await recordStart({write(){throw Error()}},id,'submitted');
});

test('journeys survive UTC rollover, pending is not live, a live shop is not an owner action',async()=>{
  const paths=[],store={async write(key){paths.push(key)}};
  const day='2027-01-01',next='2027-01-02';
  for(const step of ['onboarding_viewed','agent_prompt_copied','proof_needed']) await recordStart(store,id,step,Date.parse(day));
  await recordStart(store,id,'agent_prompt_copied',Date.parse(next));
  await recordStart(store,id,'pending',Date.parse(next),pack);
  const mark=step=>paths.push(prefix+next+'/example/'+pack+'/'+step);
  mark('issued');
  const read=at=>funnel(paths,{example:at},day,next);
  assert.equal(read().copied.listing_published,0);
  assert.equal(read(day).copied.listing_published,0);
  assert.equal(read(next).mobileWelcome.listing_published,1);
  assert.equal(read(next).all.pack_action,0);
  assert.equal(read(next).sevenDayCopyToPublication.rate,null);
  const week = at => funnel(paths,{example:at},day,'2027-01-08').sevenDayCopyToPublication;
  assert.deepEqual(week(next),{mature:1,published:1,rate:1});
  assert.equal(week('2027-01-08').rate,0);
  mark('retrieved'); mark('packview'); mark('copy');
  assert.equal(read(next).copied.live_status_read,1);
  assert.equal(read(next).copied.pack_action,1);
  assert.equal(read(next).all.agent_prompt_copied,1);
  assert.equal(funnel(paths,{},next,next).journeys,0);
  assert.ok(!JSON.stringify(read(next)).includes(id));
});
