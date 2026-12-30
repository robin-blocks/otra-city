import { launchChrome } from '../lib/headless-chrome.mjs';
import { serve } from '../lib/static-server.mjs';
import { resolve } from 'node:path';
import assert from 'node:assert/strict';
import { writeFileSync, mkdirSync } from 'node:fs';
import { renderLot } from '../api/pages.mjs';
const lot={lot:'lane-1',slug:'test-shop',name:'Fixture',address:'1 Test Lane',url:'https://example.com/'};
mkdirSync('qa-out',{recursive:true});
const fixture=resolve('qa-out/launch-fixture.html');
const sample={visits:18,passed:14,opened:9,followed:3};
writeFileSync(fixture,renderLot(lot.lot,{lots:[lot]},{lots:{[lot.lot]:lot}},
  {visits:{week:sample,month:sample,through:'2026-12-27'}}));
const {server,origin}=await serve(resolve('public'),{mounts:{'/fixture':()=>fixture}});
let chrome;
try {
  chrome=await launchChrome({width:1024,height:850,gpu:process.platform==='darwin'});
  chrome.onConsole((type,msg)=>{if(type==='error'||type==='warning') console.warn(msg.slice(0,200))});
  await chrome.goto(origin+'/claim.html?utm_source=promptfrenzy');
  assert.equal(await chrome.evaluate('document.getElementById("contract").search'),'?ref=promptfrenzy.com');
  await chrome.goto(origin+'/fixture?pack=owner&viaPack=shared#launch');
  assert.ok(await chrome.evaluate(`[...document.querySelectorAll('#launch textarea')].every(el=>el.value.endsWith('&viaPack=shared')&&!el.value.includes('pack=owner'))`));
  assert.match(await chrome.evaluate(`document.querySelector('#launch a[href*="opening.html"]').search`),/pack=owner&viaPack=shared/);
  await chrome.goto(origin+'/fixture?launch=test-shop&viaPack=shared');
  assert.match(await chrome.evaluate(`document.querySelector('a[href*="/walk"]').search`),/viaPack=shared/);
  await chrome.goto(origin+'/fixture?launch=test-shop&utm_source=facebook#launch');
  assert.deepEqual(await chrome.evaluate(`[
    document.querySelectorAll('[data-copy]:not([hidden])').length,
    document.querySelector('a[href*="/walk"]').search,
    document.querySelector('a[href*="/claim"]').search,
    document.querySelector('#facebook-post').value.includes('utm_source=facebook')
  ]`),[4,'?launch=test-shop&utm_source=facebook','?ref=facebook',true]);
  const community = await chrome.evaluate(`(async()=>{
    const root=document.querySelector('[data-community]');
    root.open=true;
    const field=root.querySelector('textarea'), link=root.querySelector('a');
    const original=field.value;
    let copied, opened=0;
    link.onclick=e=>{e.preventDefault();opened++};
    Object.defineProperty(navigator,'clipboard',{configurable:true,value:{writeText:async text=>{copied=text}}});
    const action=root.querySelector('button');
    await action.onclick();
    const prevented=opened===0 && !copied;
    field.value="I made a tool and tested it.";
    await action.onclick();
    Object.defineProperty(navigator,'clipboard',{value:null});
    await action.onclick();
    return [link.href,original,prevented,copied,opened,field.selectionEnd===field.value.length];
  })()`);
  assert.equal(community[0],'https://www.facebook.com/groups/1820076075733910/');
  assert.match(community[1],/Fixture.*[\s\S]*1 Test Lane.*launch=test-shop.*utm_content=listing/);
  assert.deepEqual(community.slice(2),[true,'I made a tool and tested it.',1,true]);
  await chrome.goto(origin+'/fixture?launch=test-shop&utm_source=facebook&utm_campaign=group_showcase&utm_content=film');
  assert.match(await chrome.evaluate(`document.querySelector('a[href*="/walk"]').search`),/utm_campaign=group_showcase.*utm_content=film/);
  const card=await chrome.evaluate(`(()=>{
    let link;
    HTMLAnchorElement.prototype.click=function(){link=this};
    document.querySelector('[data-stats-card]').click();
    return [link.download,link.href.startsWith('data:image/png;base64,'),link.href.length];
  })()`);
  assert.equal(card[0],'test-shop-2026-12-27.png');
  assert.ok(card[1]&&card[2]>5000);
  await chrome.goto(origin+'/opening.html?plot=fixux');
  const result=await chrome.evaluate(`(async()=>{
    const video=document.querySelector("video");
    for(let i=0;i<550 && !video.videoWidth;i++) {
      if(document.querySelector('#status').textContent.startsWith('Could not')) break;
      await new Promise(r=>setTimeout(r,200));
    }
    const save=document.querySelector('#save');
    return [video.videoWidth,video.videoHeight,save.download,save.href?(await (await fetch(save.href)).blob()).size:0];
  })()`,{timeoutMs:120000});
  console.log(result);
  assert.deepEqual(result.slice(0,2),[720,900]);
  assert.match(result[2],/^fixux-opening\.(mp4|webm)$/);
  assert.ok(result[3]>50000);
  await chrome.goto(origin+'/opening.html?plot=fixux&format=reel&pack=owner&viaPack=shared');
  const reel=await chrome.evaluate(`(async()=>{
    const v=document.querySelector('video');
    for(let i=0;i<500 && !v.videoWidth;i++) await new Promise(r=>setTimeout(r,200));
    return [v.videoWidth,v.videoHeight,document.querySelector('#save').download,
      document.querySelector('#caption').value.includes('launch=fixux')];
  })()`,{timeoutMs:110000});
  assert.match(await chrome.evaluate(`document.querySelector('#group-post').value`),/launch=fixux.*utm_content=film/);
  assert.match(await chrome.evaluate(`document.querySelector('#caption').value`),/viaPack=shared$/);
  assert.match(await chrome.evaluate(`document.querySelector('#back').href`),/pack=owner&viaPack=shared#launch$/);
  console.log(reel);
  assert.deepEqual(reel,[720,1280,'fixux-reel.mp4',true]);
  await chrome.goto(origin+'/?embed=1&headless=1&opening=1&plot=fixux');
  const ground=await chrome.evaluate(`(async()=>{
    for(let i=0;i<450&&!window.__city?.ready;i++)await new Promise(r=>setTimeout(r,200));
    const city=__city,p=city.lots.find(p=>p.slug==='fixux');
    city.pause();
    const x=p.x+6.5*Math.sin(p.yaw),z=p.z+6.5*Math.cos(p.yaw);
    city.teleport({x,z});city.step(1,1/60,false);
    const actor=city.createExtra();
    let low=Infinity,high=0;
    for(let i=0;i<120;i++){
      actor.update(1/60,1.35,i/60);
      const sole=Math.min(...actor.group.children.slice(1).map(leg=>
        leg.position.y-.42*leg.scale.y*Math.cos(leg.rotation.x)-.1*Math.abs(Math.sin(leg.rotation.x))));
      low=Math.min(low,sole);high=Math.max(high,sole);
    }
    return [city.streetHeight(x,z),city.stats().pos[1],low,high];
  })()`,{timeoutMs:110000});
  console.log('Pavement, player and supporting foot extrema',ground);
  assert.ok(Math.abs(ground[0]-.3)<.001 && ground[1]===.3);
  assert.ok(ground[2]>-1e-6 && ground[3]<1e-6);
} finally {await chrome?.close();server.close()}
