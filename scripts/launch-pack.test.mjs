import test from 'node:test';
import assert from 'node:assert/strict';
import status from '../api/plot-status.mjs';
import { launchPack } from '../lib/launch-pack.mjs';
import { renderLot } from '../api/pages.mjs';
import { countRaw } from '../lib/footfall.mjs';
import { launchReport } from './launch-report.mjs';

const lot = { lot:'lane-1', address:'1 Test Lane', slug:'tester', name:'Test', url:'https://tester.dev', poster:'/posters/tester-123.webp' };
const render = p => renderLot(lot.lot, { lots:[p] }, { lots:{ [lot.lot]:lot } });

test('only deployed, active third-party shops get a launch pack', () => {
  for (const p of [null, { ...lot, lot:null }, { ...lot, name:'Listing withdrawn' },
    { ...lot, notice:{} }, { ...lot, url:'https://otra.city/' }]) assert.equal(launchPack(p),null);
  const pack = launchPack(lot);
  assert.equal(pack.image_url,'https://otra.city/posters/tester-123.webp');
  assert.equal(pack.share_url,'https://otra.city/lot/lane-1?launch=tester');
  assert.ok(pack.announcement.includes(lot.address));
  assert.match(render(lot), /download="tester.webp"/);
  assert.doesNotMatch(render({ ...lot, name:'Listing withdrawn' }), /id="launch"/);
});

test('the pack offers a LinkedIn post with the same link, tagging the shop only when it has a company page', () => {
  const plain = launchPack(lot).linkedin_post;
  assert.ok(plain.text.startsWith('Test now has a shop at 1 Test Lane in @otra.city'));
  assert.ok(plain.text.endsWith('https://otra.city/lot/lane-1?launch=tester'));
  assert.deepEqual(plain.tags.map(t => t.page), ['https://www.linkedin.com/company/otra-city/']);
  assert.match(plain.note, /^Optional/);

  const company = launchPack({ ...lot, linkedin:'https://www.linkedin.com/company/test-co/' }).linkedin_post;
  assert.ok(company.text.startsWith('@Test now has a shop'));
  assert.deepEqual(company.tags.map(t => t.page),
    ['https://www.linkedin.com/company/otra-city/', 'https://www.linkedin.com/company/test-co/']);
  assert.match(company.note, /retype @otra\.city and @Test/);

  // a profile is the person posting, so it is not tagged; a bad value is ignored
  for (const linkedin of ['https://www.linkedin.com/in/someone/', 'javascript:alert(1)']) {
    const post = launchPack({ ...lot, linkedin }).linkedin_post;
    assert.ok(post.text.startsWith('Test now has'));
    assert.equal(post.tags.length, 1);
  }

  const page = render({ ...lot, linkedin:'https://www.linkedin.com/company/test-co/' });
  assert.match(page, /<textarea id="linkedin-post"[^>]*>@Test now has a shop/);
  assert.match(page, /data-copy="linkedin-post"/);
  assert.match(page, /href="https:\/\/www\.linkedin\.com\/company\/otra-city\/"[^>]*>@otra\.city<\/a> and <a href="https:\/\/www\.linkedin\.com\/company\/test-co\/"/);
});

test('missing still preserves sharing and announcement cannot escape its field', () => {
  const p = { ...lot, poster:null, name:'</textarea><script>alert(1)</script>' };
  assert.equal(launchPack(p).image_url,null);
  const page = render(p);
  assert.match(page,/No image is available/);
  assert.match(page,/launch=tester/);
  assert.doesNotMatch(page,/download=|<\/textarea><script>/);
  assert.match(page,/<textarea id="linkedin-post"[^>]*>&lt;\/textarea&gt;/);
});

test('distinct shops, full follow-up, separate actions and ordinary visits', () => {
  const start = Date.parse('2026-12-23');
  const days = countRaw(['download','copy','referred','launchfollow'].map(kind =>
    'visits/raw/2026-12-23/tester/'+kind+'~123456789abcdef0'));
  assert.equal(days['2026-12-23'].tester.visits,0);
  days['2026-12-24'] = { tester:{ followed:1, download:1 } };
  const merged = new Map([['["tester.dev","tester"]',start],['["young.dev","young"]',start+86400000],
    ['["otra.city","city"]',start]]);
  assert.deepEqual(launchReport(merged,{days,rolled_through:'2026-12-29'},start),{
    through:'2026-12-29', cohort:2, mature:1, download:1, copy:1, used:1, referred:1,
    usedAndReferred:1, launchfollow:1, followedDays2to7:1 });
  assert.throws(()=>launchReport(merged,{days,rolled_through:'2027-02-01'},start));
});

test('status waits for the manifest and uses the final deployed lot', async t => {
  let lots = [];
  t.mock.method(globalThis, 'fetch', async url => Response.json(
    url.endsWith('index.json') ? { lots } : { slug:lot.slug, lot:'requested' }));
  const read = async () => {
    let result;
    await status({ url:'/?slug=tester', headers:{ host:'fixture.invalid' } },
      { setHeader() {}, end(json) { result = JSON.parse(json); } });
    return result;
  };
  const pending = await read();
  assert.equal(pending.stage,'deploying');
  assert.equal(pending.launch_pack,null);
  lots = [lot];
  const published = await read();
  assert.equal(published.live,true);
  assert.equal(published.launch_pack.pack_url,published.lot_url+'#launch');
  lots = [{ ...lot, name:'Listing withdrawn' }];
  assert.equal((await read()).launch_pack,null);
});
