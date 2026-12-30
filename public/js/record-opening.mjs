import {mountCommunity} from './community.mjs';
import {filmOptions} from './opening-options.mjs';
import {opening} from './opening.mjs';
import {metric} from './launch-metrics.mjs';
const slug = new URLSearchParams(location.search).get('plot');
const status = document.querySelector('#status');
const save = document.querySelector('#save');
const video = document.querySelector('video');
const canvas = document.querySelector('canvas');
const frame = document.createElement('iframe');
frame.inert = true;
frame.title = 'Shop renderer';
const params = new URLSearchParams(location.search);
const reel = params.get('format')==='reel';
const caption = document.querySelector('#caption');
const share = document.querySelector('#share');
let stream;
function ready(blob, ext) {
  const file = new File([blob], slug+(reel?'-reel.':'-opening.')+ext, {type:'video/'+ext});
  video.src=save.href=URL.createObjectURL(file);
  save.download=file.name;
  save.textContent='Download '+ext.toUpperCase();
  save.addEventListener('click',e=>metric(slug,e.isTrusted?'videodownload':'videoauto'));
  canvas.hidden=true;
  video.hidden=save.hidden=false;
  status.textContent='Your film is ready. Copy the caption before sharing if your app accepts video only.';
  if (navigator.share && navigator.canShare?.({files:[file]})) {
    share.hidden=false;
    share.onclick=async()=>{
      try { await navigator.share({files:[file],text:caption.value}); metric(slug,'videoshare'); }
      catch(e) { if(e.name!=='AbortError') status.textContent='Download the film and attach it in your app.'; }
    };
  }
  metric(slug,'videoready');
  if(params.get('download')==='1') save.click();
}
async function film() {
  if (!/^[a-z0-9][a-z0-9-]{1,38}[a-z0-9]$/.test(slug || '')) throw Error('Invalid shop');
  const manifest = await fetch('/plots/index.json').then(r=>r.json());
  const p = manifest.lots.find(l=>l.slug===slug);
  if (!p?.lot || p.notice || p.name==='Listing withdrawn') throw Error('Shop unavailable');
  document.querySelector('h1').textContent=p.name;
  const back = document.querySelector('#back');
  back.href='/lot/'+p.lot+'#launch';
  back.textContent='Back to your poster and captions';
  mountCommunity(document.querySelector('[data-community]'),p,'film');
  const options=filmOptions(p);
  for(const key of ['feed','reel']) document.getElementById(key).href=options[key].replace('https://otra.city','');
  document.getElementById(reel?'reel':'feed').setAttribute('aria-current','page');
  if(reel) {
    canvas.height=1280;
    canvas.parentElement.style.aspectRatio='9/16';
  }
  caption.value=options.caption;
  if(params.has('pack') && params.has('viaPack')) {
    const viaPack=params.get('viaPack');
    const tags=new URLSearchParams({pack:params.get('pack'),viaPack});
    back.href='/lot/'+p.lot+'?'+tags+'#launch';
    for(const key of ['feed','reel']) document.getElementById(key).href+='&'+tags;
    caption.value+='&viaPack='+encodeURIComponent(viaPack);
    document.querySelector('#group-post').value+='&viaPack='+encodeURIComponent(viaPack);
  }
  const copy=document.querySelector('#copy');
  copy.onclick=async()=>{
    try {await navigator.clipboard.writeText(caption.value);copy.textContent='Copied';metric(slug,'copy');}
    catch {caption.select();copy.textContent='Select Copy on your device';metric(slug,'copyfailed');}
  };
  caption.oninput=()=>copy.textContent='Copy caption';
  metric(slug,'videostart');
  if(reel && options.mp4) {
    try {
      const r=await fetch(new URL(options.mp4).pathname);
      if(r.ok && r.headers.get('content-type')?.startsWith('video/mp4')) return ready(await r.blob(),'mp4');
    } catch { /* render locally if the static asset cannot be read */ }
  }
  const mimeType=['video/mp4;codecs=avc1.42001f','video/mp4','video/webm;codecs=vp8'].find(t=>window.MediaRecorder?.isTypeSupported(t));
  if (!mimeType || !canvas.captureStream) throw Error('Recording unavailable');
  frame.src='/?headless=1&embed=1&opening=1&plot='+slug;
  document.body.append(frame);
  for (let i=0;i<450 && !frame.contentWindow.__city?.ready;i++) await new Promise(r=>setTimeout(r,200));
  const city = frame.contentWindow.__city;
  if (!city?.ready) throw Error('Loading timed out');
  city.pause();
  city.step(45,1/24,false);
  const draw = opening(city,slug,canvas);
  draw(0);
  status.textContent='Filming your opening. Keep this tab visible.';
  stream=canvas.captureStream(24);
  const recorder=new MediaRecorder(stream,{mimeType,videoBitsPerSecond:5500000});
  const chunks=[];
  await new Promise((resolve,reject)=>{
    let raf;
    const cleanup = () => {
      cancelAnimationFrame(raf);
      document.removeEventListener('visibilitychange',visibility);
    };
    const visibility = () => {
      if (document.hidden) {
        cleanup();
        if (recorder.state==='recording') recorder.stop();
        reject(Error('Tab hidden'));
      }
    };
    recorder.ondataavailable=e=>{if(e.data.size)chunks.push(e.data)};
    recorder.onstop=()=>{cleanup();resolve()};
    recorder.onerror=e=>{cleanup();reject(e.error)};
    recorder.start();
    document.addEventListener('visibilitychange',visibility);
    const start=performance.now();
    function tick(now) {
      try {
        const t=(now-start)/1000;
        draw(t);
        if(t>=8) recorder.stop();
        else raf=requestAnimationFrame(tick);
      } catch(e) { cleanup();reject(e); }
    }
    raf=requestAnimationFrame(tick);
  });
  if(!chunks.length) throw Error('No frames');
  const ext=mimeType.includes('mp4')?'mp4':'webm';
  ready(new Blob(chunks,{type:'video/'+ext}), ext);
}
film().catch(error=>{
  console.warn(error);
  status.textContent='Could not record. Check that the shop is live and retry in a visible tab with WebGL and recording enabled, or use the poster.';
  if (/^[a-z0-9-]{3,40}$/.test(slug || '')) metric(slug,'videofailed');
}).finally(()=>{stream?.getTracks().forEach(t=>t.stop());frame.remove()});
