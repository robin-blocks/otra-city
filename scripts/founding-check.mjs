import assert from 'node:assert/strict';
import {mkdirSync,readFileSync,writeFileSync} from 'node:fs';
import {resolve} from 'node:path';
import {launchChrome} from '../lib/headless-chrome.mjs';
import {serve} from '../lib/static-server.mjs';

mkdirSync('qa-out',{recursive:true});
const fixture=resolve('qa-out/founding-open.mjs');
writeFileSync(fixture,readFileSync('public/js/founding-25.mjs','utf8')
  .replace('inboxReady = false','inboxReady = true').replace('now = Date.now()', 'now = 1'));
const {server,origin}=await serve(resolve('public'),{mounts:{
  '/founding-25':()=>resolve('public/founding-25.html'),
  '/js/founding-25.mjs':()=>fixture,
}});
let chrome;
try {
  chrome=await launchChrome({width:1280,height:900});
  for(const width of [1280,768,390,320]){
    await chrome.send('Emulation.setDeviceMetricsOverride',{width,height:900,deviceScaleFactor:1,mobile:false});
    await chrome.goto(origin+'/founding-25?via=agent&shop=tester');
    assert.equal(await chrome.evaluate('document.documentElement.scrollWidth'),width);
    assert.ok(await chrome.evaluate('document.images[0].naturalWidth'));
    assert.equal(await chrome.evaluate('document.querySelector("#contact").hidden'),false);
    assert.match(await chrome.evaluate('decodeURIComponent(document.querySelector("#email").href)'),/^mailto:mayor@otra.city\?subject=Founding 25 \/ agent \/ tester/);
    const safety=await chrome.evaluate('document.getElementById("safety").innerText');
    assert.match(safety,/AI is optional/);
    assert.match(safety,/No repository access/);
    assert.match(safety,/test manually or decline/);
    assert.doesNotMatch(await chrome.evaluate('document.body.innerText'),/spare AI|usage limit|run out/i);
    writeFileSync('qa-out/founding-'+width+'.png',await chrome.screenshot());
  }
  const shop=JSON.parse(readFileSync('public/plots/index.json')).lots.find(p=>p.url&&!p.notice&&p.name!=='Listing withdrawn');
  await chrome.goto(origin+'/weekly.html?via=agent&shop='+shop.slug);
  assert.equal(await chrome.evaluate(`(async()=>{
    for(let i=0;i<100&&document.querySelector('form').hidden;i++)await new Promise(r=>setTimeout(r,25));
    let posted;
    window.fetch=async(_,opts)=>{posted=JSON.parse(opts.body);return Response.json({message:'OK'})};
    document.querySelector('#email').value='local@example.org';
    document.querySelector('#agree').checked=true;
    document.querySelector('button').click();
    return posted?.via;
  })()`),'agent');
  console.log('Pass: Founding 25 desktop and mobile, email draft, weekly source');
} finally {
  await chrome?.close();
  server.close();
}
