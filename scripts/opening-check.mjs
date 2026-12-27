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
  await chrome.goto(origin+'/fixture?launch=test-shop&utm_source=facebook#launch');
  assert.deepEqual(await chrome.evaluate(`[
    document.querySelectorAll('[data-copy]:not([hidden])').length,
    document.querySelector('a[href*="/walk"]').search,
    document.querySelector('a[href*="/claim"]').search,
    document.querySelector('#facebook-post').value.includes('utm_source=facebook')
  ]`),[4,'?launch=test-shop&utm_source=facebook','?ref=facebook',true]);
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
} finally {await chrome?.close();server.close()}
