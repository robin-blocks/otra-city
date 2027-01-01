// Local touch browser smoke test. No public submission or analytics.
import assert from 'node:assert/strict';
import { writeFileSync, mkdirSync } from 'node:fs';
import { launchChrome } from '../lib/headless-chrome.mjs';
import { serve } from '../lib/static-server.mjs';
const {server,origin} = await serve('public');
const output = 'qa-out/onboarding';
mkdirSync(output,{recursive:true});
try {
  const page = await launchChrome({sandbox:true, timeoutMs:90000,
    args:['--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE localhost, EXCLUDE 127.0.0.1']});
  try {
    const run = query => page.evaluate(query);
    const shot = async name => writeFileSync(output+'/'+name+'.png',await page.screenshot());
    const size = (width,height) => page.send('Emulation.setDeviceMetricsOverride',
      {width,height,mobile:true,deviceScaleFactor:1});
    const visit = async (path,selector) => {
      await page.goto(origin+path);
      await run(`(async()=>{
        for(let i=0;i<400;i++){
          if(document.querySelector('${selector}'))return true;
          await new Promise(r=>setTimeout(r,100));
        }
        throw Error(document.body.innerText.slice(-160));
      })()`);
    };
    await size(390,844);
    await page.send('Emulation.setTouchEmulationEnabled',{enabled:true,maxTouchPoints:5});
    await visit('/?ref=reddit','#overview.welcoming');
    await shot('start');
    assert.equal(await run('document.querySelector(".city-start a").search'),'?ref=reddit');
    await run('document.querySelector(".explore").click()');
    assert.equal(await run('document.querySelector(".discover").offsetWidth>0'),true);
    await run('document.querySelector(".shop-marker").click()');
    await shot('shop');
    assert.equal(await run('document.querySelector(".shop-start").search'),'?ref=reddit');
    await visit('/','#overview.is-mobile');
    assert.equal(await run('!!document.querySelector(".welcoming")'),false);
    await run('document.querySelector(".ov-menu").click();document.querySelector(".ov-links button").click()');
    await size(320,568);
    await shot('small');
    await size(844,390);
    await shot('wide');
    await size(390,844);
    await visit('/claim.html?ref=reddit','#quick-start:not([hidden]) #preview:not([hidden])');
    await run(`document.querySelector('#preview img').decode()`);
    await shot('claim');
    assert.equal(await run(`document.querySelector('#preview').click();
      document.querySelector('video').src.includes('/openings/')`),true);
    assert.equal(await run(`document.querySelector('#site').value='example.org';
      document.querySelector('#start-form').requestSubmit();
      document.querySelector('#agent-copy').value.includes('submit?ref=reddit&start=')`),true);
    await shot('copy');
    // Exercise clipboard success and failure without touching the system clipboard.
    assert.equal(await run(`(async()=>{
      const button = document.getElementById('copy-agent');
      const prompt = document.getElementById('agent-copy');
      let text;
      Object.defineProperty(navigator,'clipboard',{value:{writeText:async value=>{text=value}}});
      await button.onclick();
      if (text!==prompt.value || !text.includes('https://example.org/')) return false;
      navigator.clipboard.writeText = async()=>{throw Error()};
      await button.onclick();
      return prompt.selectionEnd === text.length && prompt.selectionStart === 0;
    })()`),true);
    assert.equal(await run(`document.querySelector('#edit-site').click();document.querySelector('#site').value`),'example.org');
    console.log('Mobile onboarding passed');
  } finally { await page.close(); }
} finally { server.close(); }
