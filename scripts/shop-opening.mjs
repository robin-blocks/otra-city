// node scripts/shop-opening.mjs fixux [--stills]
import { launchChrome } from '../lib/headless-chrome.mjs';
import { serve } from '../lib/static-server.mjs';
import { resolve } from 'node:path';
import { writeFileSync, mkdirSync } from 'node:fs';
import { spawn } from 'node:child_process';
import { once } from 'node:events';
const slug = process.argv[2];
if (!/^[a-z0-9][a-z0-9-]{1,38}[a-z0-9]$/.test(slug)) throw Error('Supply a shop slug');
mkdirSync('qa-out/opening',{recursive:true});
const tall=process.argv.includes('--reel');
const path='qa-out/opening/'+slug+(tall?'-reel':'');
const {server,origin}=await serve(resolve('public'));
let chrome, enc;
try {
  chrome=await launchChrome({width:720,height:900,gpu:process.platform==='darwin'});
  chrome.onConsole((type,msg)=>{if(type==='error') console.warn(msg.slice(0,160))});
  await chrome.goto(origin+'/?embed=1&headless=1&opening=1&plot='+slug);
  await chrome.evaluate(`(async()=>{
    for(let i=0;i<450 && !window.__city?.ready;i++) await new Promise(r=>setTimeout(r,200));
    const out=document.createElement('canvas');out.width=720;out.height=${tall?1280:900};
    __city.pause();__city.step(45,1/24,false);
    const draw=(await import('/js/opening.mjs')).opening(__city,'${slug}',out);
    window.capture=t=>{draw(t);return out.toDataURL('image/jpeg',.96).split(',')[1]};
  })()`,{timeoutMs:105000});
  const frame=async t=>Buffer.from(await chrome.evaluate('capture('+t+')'),'base64');
  if(process.argv.includes('--stills')){
    for(const t of [0,3,7]) writeFileSync(path+t+'.jpg',await frame(t));
  } else {
    enc=spawn('ffmpeg',['-loglevel','error','-y','-f','image2pipe','-framerate','24','-i','-','-vf','scale=in_range=full:out_range=tv:out_color_matrix=bt709','-color_range','tv','-colorspace','bt709','-c:v','libx264','-pix_fmt','yuv420p','-crf','20','-maxrate','5M','-bufsize','8M','-movflags','+faststart',path+'.mp4'],{stdio:['pipe','inherit','inherit']});
    const done=once(enc,'close');
    for(let i=0;i<192;i++) if(!enc.stdin.write(await frame(i/24))) await once(enc.stdin,'drain');
    enc.stdin.end();
    if((await done)[0]) throw Error('Video encoding failed');
    console.log(path+'.mp4');
  }
} finally {enc?.stdin.end();await chrome?.close();server.close()}
