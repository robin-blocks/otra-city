import { launchChrome } from '../lib/headless-chrome.mjs';
import { serve } from '../lib/static-server.mjs';
import { resolve } from 'node:path';
import { mkdirSync, writeFileSync } from 'node:fs';
import assert from 'node:assert/strict';
const {server,origin}=await serve(resolve('public'));
let chrome;
mkdirSync('qa-out',{recursive:true});
try {
  chrome=await launchChrome({width:1366,height:820,gpu:process.platform==='darwin'});
  chrome.onConsole((type,msg)=>{if(type==='error')console.warn(msg.slice(0,140))});
  await chrome.goto(origin+'/?map=&headless=1&utm_source=facebook');
  const read=code=>chrome.evaluate(code);
  await read(`(async()=>{for(let n=0;n<160&&!document.querySelector('.discover');n++) await new Promise(r=>setTimeout(r,100))})()`);
  await read(`window.panel=document.querySelector('.discover');panel.querySelector('nav button').click()`);
  for (const [width,height] of [[1366,820],[390,844]]) {
    await chrome.send('Emulation.setDeviceMetricsOverride',{width,height,deviceScaleFactor:1,mobile:false});
    const n=await read("panel.querySelectorAll('.matches button').length");
    assert.ok(n>0);
    writeFileSync('qa-out/discover-'+width+'.jpg',await chrome.screenshot({format:'jpeg'}));
  }
  assert.equal(await read(`(async()=>{
    panel.querySelectorAll('nav button')[1].click();
    for(let i=0;i<100&&panel.innerText.includes('Checking');i++)await new Promise(r=>setTimeout(r,60));
    return panel.innerText.includes('openings in the last 7 days')
  })()`),true);
  assert.equal(await read(`(()=>{
    const q=panel.querySelector('input');q.value='fixux';q.dispatchEvent(new Event('input'));
    panel.querySelector('.matches button').click();return document.querySelector('.ov-card.on [data-follow]').dataset.follow;
  })()`),'fixux');
  writeFileSync('qa-out/discover-card.jpg',await chrome.screenshot({format:'jpeg'}));
  assert.ok(await read(`document.querySelector('.ov-x').click();panel.querySelector('nav button:last-child').click();!!document.querySelector('.ov-card.on [data-follow]')`));
  console.log('Featured, recent, search, shop card and random pick passed');
} finally {await chrome?.close();server.close()}
