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
let stream;
async function film() {
  if (!/^[a-z0-9][a-z0-9-]{1,38}[a-z0-9]$/.test(slug || '')) throw Error('Invalid shop');
  const manifest = await fetch('/plots/index.json').then(r=>r.json());
  const p = manifest.lots.find(l=>l.slug===slug);
  if (!p?.lot || p.notice || p.name==='Listing withdrawn') throw Error('Shop unavailable');
  document.querySelector('h1').textContent=p.name;
  const back = document.querySelector('#back');
  back.href='/lot/'+p.lot+'#launch';
  back.textContent='Back to your poster and captions';
  metric(slug,'videostart');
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
  video.src=save.href=URL.createObjectURL(new Blob(chunks,{type:'video/'+ext}));
  save.download=slug+'-opening.'+ext;
  save.textContent='Download '+ext.toUpperCase();
  save.addEventListener('click',()=>metric(slug,'videodownload'));
  canvas.hidden=true;
  video.hidden=save.hidden=false;
  status.textContent='Your film is ready. Preview it before sharing.';
  metric(slug,'videoready');
}
film().catch(error=>{
  console.warn(error);
  status.textContent='Could not record. Check that the shop is live and retry in a visible tab with WebGL and recording enabled, or use the poster.';
  if (/^[a-z0-9-]{3,40}$/.test(slug || '')) metric(slug,'videofailed');
}).finally(()=>{stream?.getTracks().forEach(t=>t.stop());frame.remove()});
