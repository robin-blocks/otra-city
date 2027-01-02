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
  assert.ok(plain.text.endsWith('https://otra.city/lot/lane-1?launch=tester&utm_source=linkedin&utm_medium=social&utm_campaign=shop_opening'));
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
  const days = countRaw(['download','copy','referred','launchfollow','groupview','groupopen','groupcopy','groupvisit','groupfollow'].map(kind =>
    'visits/raw/2026-12-23/tester/'+kind+'~123456789abcdef0'));
  assert.equal(days['2026-12-23'].tester.visits,0);
  days['2026-12-24'] = { tester:{ followed:1, download:1 } };
  const merged = new Map([['["tester.dev","tester"]',start],['["young.dev","young"]',start+86400000],
    ['["otra.city","city"]',start]]);
  assert.deepEqual(launchReport(merged,{days,rolled_through:'2026-12-29'},start),{
    through:'2026-12-29', cohort:2, mature:1, download:1, copy:1, used:1, referred:1,
    packview:0, copyfailed:0, videostart:0, videoready:0, videodownload:0, videofailed:0,
    groupview:1, groupopen:1, groupcopy:1, groupvisit:1, groupfollow:1,
    facebookvisit:0, facebookfollow:0, linkedinvisit:0, linkedinfollow:0,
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
  assert.equal(pending.verification,undefined);
  assert.match(pending.badge.note,/Paste/);
  lots = [lot];
  const published = await read();
  assert.equal(published.live,true);
  assert.equal(published.verification.action_required,false);
  assert.equal(published.verification.complete,true);
  assert.match(published.badge.note,/badge is optional/);
  assert.doesNotMatch(published.badge.note,/Paste/);
  const handoff=published.owner_handoff;
  assert.equal(handoff.introductions.signup_url,'https://otra.city/introductions.html?shop=tester&via=agent');
  assert.ok(handoff.follow_up.includes(handoff.introductions.signup_url));
  assert.match(published.owner_handoff.next,/first reply.*Open to introductions.*Never collect email.*scout three nearby shops.*approval/);
  assert.equal(published.launch_pack.pack_url,published.lot_url+'#launch');
  lots = [{ ...lot, name:'Listing withdrawn' }];
  assert.equal((await read()).launch_pack,null);
});

test('Facebook identities are canonical, optional and never inferred as approval', async () => {
  const { normaliseFacebook, isFacebook, facebookOnPage } = await import('../lib/facebook.mjs');
  const page = 'https://www.facebook.com/Shop.Tools/';
  assert.equal(normaliseFacebook('m.facebook.com/Shop.Tools?ref=feed'), page);
  assert.equal(normaliseFacebook('facebook.com/profile.php?id=123456&ref=feed'), 'https://www.facebook.com/profile.php?id=123456');
  assert.equal(facebookOnPage('<a href="'+page+'">Shop</a>'),page);
  assert.equal(facebookOnPage('<a href="'+page+'"></a><a href="https://facebook.com/Other"></a>'),null);
  for (const bad of ['https://www.facebook.com/sharer.php?u=x','https://facebook.com/groups/123',
    'https://facebook.com.evil.com/test','https://www.facebook.com/l.php/','javascript:alert(1)',123]) {
    assert.ok(!isFacebook(normaliseFacebook(bad)));
    assert.doesNotMatch(render({...lot,facebook:bad}),/<b>Facebook<\/b>/);
  }
  const shop = {...lot,facebook:page};
  assert.match(render(shop),/<b>Facebook<\/b>/);
  assert.ok(render(shop).includes('"sameAs":["'+page+'"]'));
  const pack = launchPack(shop);
  assert.equal(pack.facebook_post.page,page);
  assert.match(pack.facebook_post.text,/launch=tester&utm_source=facebook/);
  assert.match(pack.video_url,/opening.html\?plot=tester$/);
});

test('owner handoff distinguishes a preview from an attributable share', async () => {
  const { ownerHandoff } = await import('../lib/owner.mjs');
  const owner = ownerHandoff(lot, launchPack(lot), {week:{passed:31,opened:7,followed:2}});
  assert.match(owner.last_7_days,/2 website clicks/);
  assert.doesNotMatch(owner.message,/launch=/);
  assert.match(owner.caption,/launch=tester/);
  assert.equal(owner.video.mp4, null);
  assert.match(owner.video.download,/format=reel&download=1$/);
  assert.match(owner.video.caption,/launch=tester.*utm_content=film/);
  assert.equal(owner.facebook_group.url,'https://www.facebook.com/groups/1820076075733910/');
  assert.match(owner.facebook_group.text,/launch=tester&utm_source=facebook.*utm_campaign=group_showcase&utm_content=agent/);
  assert.match(owner.facebook_caption,/utm_source=facebook/);
  const reel = '/openings/tester-0123456789ab.mp4';
  assert.equal(launchPack({...lot,reel}).video.mp4,'https://otra.city'+reel);
  assert.equal(launchPack({...lot,reel:'https://example.org/movie.mp4'}).video.mp4,null);
  assert.equal(ownerHandoff(null,null,null),null);
});

test('diagnostic events count once without inflating visits', () => {
  const raw = ['packview','copyfailed','videostart','videoready','videodownload','facebookvisit','facebookfollow'].map(kind =>
    'visits/raw/2026-12-23/tester/'+kind+'~123456789abcdef0');
  const d = countRaw(raw)['2026-12-23'].tester;
  assert.equal(d.visits,0);
  assert.equal(d.facebookfollow,1);
  assert.equal(d.packview,1);
  assert.equal(d.videodownload,1);
});

test('weekly owner card separates adjacent UTC weeks and counts today once',async()=>{
  const {visitsFor,forgetCache}=await import('../lib/footfall.mjs');
  const {ownerHandoff}=await import('../lib/owner.mjs');
  forgetCache();
  const store={
    read:async()=>JSON.stringify({rolled_through:'2026-12-26',days:{
      '2026-12-13':{tester:{followed:4}}, '2026-12-14':{tester:{followed:3}},
      '2026-12-20':{tester:{followed:2}}, '2026-12-21':{tester:{followed:1}}}}),
    list:async prefix=>[prefix+'followed~123456789abcdef0']
  };
  const v=await visitsFor(store,'tester',{now:Date.parse('2026-12-27T12:00Z')});
  const report=ownerHandoff(lot,launchPack(lot),v).weekly_report;
  assert.deepEqual([report.last_7_days.followed,report.prior_7_days.followed,report.last_30_days.followed],[2,5,11]);
  forgetCache();
});

test('weekly links distinguish agent and shop, pilot links respect intake and sanitise sources',async()=>{
  const {ownerHandoff}=await import('../lib/owner.mjs');
  const {application,invitation,intake,closes}=await import('../public/js/founding-25.mjs');
  const owner=ownerHandoff(lot,launchPack(lot));
  assert.deepEqual(owner.founding_25,invitation(lot.slug) ?? undefined);
  assert.equal(owner.weekly_email.signup_url,'https://otra.city/weekly.html?shop=tester&via=agent');
  assert.match(render(lot),/weekly.html\?shop=tester&amp;via=shop/);
  assert.equal(intake(closes-1,false),'preview');
  assert.equal(intake(closes,true),'closed');
  assert.equal(invitation('tester','closed'),null);
  assert.equal(invitation('tester','preview'),null);
  const offer=invitation('tester',intake(closes-1,true));
  assert.match(offer.message,/yourself or with an isolated AI agent/);
  assert.match(offer.instructions,/separate owner approval/);
  assert.match(offer.precautions,/signed-out, isolated browser without private files/);
  assert.match(offer.precautions,/Stop at sign-in, payment/);
  const url=new URL(offer.url);
  const body=new URL(application(url.searchParams).href).searchParams.get('body');
  assert.match(body,/manually, with an agent, or either/);
  assert.doesNotMatch(body+offer.message,/spare|allowance|usage limit|run out/i);
  assert.equal(url.pathname,'/founding-25');
  assert.match(decodeURIComponent(application(url.searchParams).href),/Founding 25 \/ agent \/ tester/);
  for(const source of ['reddit','direct','agent']){
    assert.equal(application(new URLSearchParams({via:source})).via,source);
  }
  const bad=application(new URLSearchParams('via=foo&shop=abc%0Abcc:someone'));
  assert.equal(bad.via,'unknown');
  assert.doesNotMatch(bad.href,/bcc|someone|foo/);
});

test('published details are used in every draft without inventing a maker or a result', () => {
  const p = { ...lot, description:'Compare walking routes by distance and shade.' };
  const pack = launchPack(p);
  for (const text of [pack.announcement, pack.facebook_group.text, pack.facebook_post.text,
    pack.video.caption, pack.linkedin_post.text]) {
    assert.ok(text.includes(p.description));
    assert.ok(text.includes(p.address));
    assert.ok(text.includes(pack.share_url));
    assert.doesNotMatch(text,/I built|\[what /);
  }
  assert.ok(launchPack({...lot,tagline:'Map your route'}).announcement.includes('Map your route.'));
  assert.doesNotMatch(launchPack(lot).facebook_group.text,/undefined|I built|\[what /);
});

test('portable owner summary is escaped, uses the public pack and handles missing assets', () => {
  const page = render({...lot, description:'</textarea><script>alert(1)</script>',reel:'/openings/tester-123456789abc.mp4'});
  assert.match(page,/data-copy="owner-summary".*Copy owner handoff/);
  const summary = page.match(/<textarea id="owner-summary"[^>]*>([\s\S]*?)<\/textarea>/)[1];
  assert.match(summary,/verification is complete/);
  assert.match(summary,/Open to introductions.*introductions.html\?shop=tester&amp;via=agent[\s\S]*Launch pack[\s\S]*scout three nearby shops/);
  assert.match(page,/introductions.html\?shop=tester&amp;via=shop/);
  assert.match(summary,/tester-123456789abc.mp4/);
  assert.match(summary,/tester-123.webp/);
  assert.ok(summary.includes('&lt;script&gt;'));
  assert.doesNotMatch(summary,/handoff=|viaPack=|[?&]pack=|<script>/);
  const fallback = render({...lot,poster:null});
  assert.match(fallback,/Video maker · https:/);
  assert.doesNotMatch(fallback,/Poster · null/);
  assert.doesNotMatch(render({...lot,notice:{}}),/owner-summary/);
});

test('scouting follows the in-game compass, filters inactive shops and pages by distance', async () => {
  const { nearby } = await import('../lib/scouting.mjs');
  const shop = (slug,x,z,extra={}) => ({...lot, slug, name:slug, lot:slug, road:'lane', x,z, ...extra});
  const city = { lots: [
    shop('home',0,0), shop('west',-3,0), shop('east',3,0), shop('north',0,-1),
    shop('south',0,2), shop('other',3,4,{road:'other'}), shop('far',8,1),
    shop('closed',0,1,{notice:{}}), shop('gone',1,1,{name:'Listing withdrawn'}),
    shop('missing',null,0)
  ] };
  const result = nearby(city,'home');
  assert.deepEqual(result.shops.map(s => [s.direction,s.distance_m]), [['N',1],['S',2],['E',3],['W',3],['SE',5]]);
  assert.equal(result.shops.at(-1).same_road,false);
  assert.match(result.more,/home\/nearby\?offset=5$/);
  assert.deepEqual(nearby(city,'home',5).shops.map(s => s.slug),['far']);
  assert.equal(nearby(city,'home',5).more,null);
  assert.equal(nearby(city,'gone'),null);
  assert.equal(nearby(city,'north').shops[0].slug,'home');
  assert.match(result.shops[0].explore_from_here,/north\/nearby$/);
});

test('public scouting route is read only and does not require a visitor', async () => {
  const { default: pages } = await import('../api/pages.mjs');
  const { readFileSync } = await import('node:fs');
  const manifest = JSON.parse(readFileSync(new URL('../public/plots/index.json',import.meta.url)));
  const p = manifest.lots.find(l => launchPack(l));
  async function request(method, id, offset='0') {
    const res = { setHeader(){}, end(body){ this.data = body && JSON.parse(body); } };
    await pages({method,url:'/api/pages?page=nearby&id='+id+'&offset='+offset},res);
    return res;
  }
  assert.equal((await request('POST',p.slug)).statusCode,405);
  assert.equal((await request('GET',p.slug,'-1')).statusCode,400);
  assert.equal((await request('GET','missing-scouting-fixture-9999')).statusCode,404);
  const {data,statusCode} = await request('GET',p.slug);
  assert.equal(statusCode,200);
  assert.equal(data.source,'directory');
  assert.equal(data.from.slug,p.slug);
  const first = data.shops[0];
  assert.equal((await request('GET',first.slug)).data.from.slug,first.slug);
  const page = renderLot(p.lot, manifest, {lots:{[p.lot]:p}});
  assert.ok(page.includes(data.from.explore_from_here));
  assert.ok(page.includes(first.listing));
  assert.match(page,/supplied data, directory lookup or observed 3D visit/);
});
