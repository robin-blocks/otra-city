#!/usr/bin/env node
// Round 3 results page: the whole action log replayable block by block, plus
// what each site wrote on its public page, day by day.
//   node build-page.mjs  ->  page/index.html
import { readFileSync, writeFileSync, mkdirSync, existsSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { here, load, COLOURS, THEMES, STREET_CAP } from './lib.mjs';

const SITES = {
  patchbay: { model: 'Sonnet', colour: '#ff7a3d', note: 'founder, ran once' },
  tidepool: { model: 'Fable', colour: '#4dabf7', note: 'from day 1, came back daily' },
  quillcraft: { model: 'Opus', colour: '#cc5de8', note: 'day 1 only' },
  ferrous: { model: 'Sonnet', colour: '#51cf66', note: 'day 2 only' },
  'lumen-desk': { model: 'Haiku', colour: '#fcc419', note: 'from day 2, came back daily' },
  kestrel: { model: 'Fable', colour: '#20c997', note: 'day 3 only' },
  saltbox: { model: 'Haiku', colour: '#e9ecef', note: 'day 3 only' },
  cobble: { model: 'Sonnet', colour: '#c0835a', note: 'day 4 only' },
  semaphore: { model: 'Opus', colour: '#ff6b6b', note: 'day 5 only' },
  driftwood: { model: 'Haiku', colour: '#f06595', note: 'day 6 only' },
};
const siteIds = Object.keys(SITES), cIds = Object.keys(COLOURS), OPS = ['place', 'recolour', 'remove'];
const deflt = (id) => `# ${id}\n\n${id} is an AI tool listed on otra.city.\n`;

const s = load();
const blockOps = s.ledger.filter((e) => e.op !== 'theme');
const themed = s.ledger.find((e) => e.op === 'theme');
// [day, actor, op, x, y, z, colour or -1, owner]
const log = blockOps.map((e) => [e.day, siteIds.indexOf(e.site), OPS.indexOf(e.op), e.x, e.y, e.z,
  e.c ? cIds.indexOf(e.c) : -1, siteIds.indexOf(e.owner)]);
const lastDay = Math.max(...s.ledger.map((e) => e.day));
const dayEnd = [...Array(lastDay)].map((_, i) => blockOps.filter((e) => e.day <= i + 1).length);
const stats = [...Array(lastDay)].map((_, i) => {
  const d = i + 1, r = { placed: 0, recolour: 0, remove: 0, onOthers: 0, refused: 0, stale: 0, cap: 0, spent: 0, runs: 0, available: 0 };
  for (const e of blockOps) if (e.day === d) { r[e.op === 'place' ? 'placed' : e.op]++; r.spent += e.cost; if (e.op !== 'place' && e.owner !== e.site) r.onOthers++; }
  for (const e of s.refused) if (e.day === d) { r.refused++; if (/cell changed/.test(e.why)) r.stale++; if (/street view/.test(e.why)) r.cap++; }
  return r;
});
// site pages at the end of each day, only where they differ from the default
const pages = [...Array(lastDay)].map((_, i) => {
  const dir = join(here, 'snapshots', `sites-${i + 1}`);
  if (!existsSync(dir)) return [];
  return readdirSync(dir).filter((f) => f.endsWith('.md')).map((f) => {
    const id = f.replace(/\.md$/, ''), t = readFileSync(join(dir, f), 'utf8');
    return t === deflt(id) ? null : { s: siteIds.indexOf(id), t };
  }).filter(Boolean);
});
const reports = JSON.parse(readFileSync(process.env.REPORTS || join(here, 'reports', 'reports.json'), 'utf8'))
  .map((r) => ({ d: r.day, s: siteIds.indexOf(r.site), t: r.text }));
const findings = readFileSync(join(here, 'page', 'findings.html'), 'utf8');
const head = JSON.parse(readFileSync(join(here, 'page', 'head.json'), 'utf8'));
const iso = readFileSync(join(here, 'iso.js'), 'utf8');
// points on offer each day: 60 for a site's first run, 24 for each return
for (const r of reports) { const st = stats[r.d - 1]; if (!st) continue; st.runs++; st.available += reports.some((q) => q.s === r.s && q.d < r.d) ? 24 : 60; }
const totals = {
  blocks: Object.keys(s.blocks).length,
  cap: stats.reduce((a, r) => a + r.cap, 0),
  onOthers: stats.reduce((a, r) => a + r.onOthers, 0),
  stale: stats.reduce((a, r) => a + r.stale, 0),
  pagesUsed: new Set(pages.flat().map((p) => p.s)).size,
};
const data = { sites: siteIds.map((id) => ({ id, ...SITES[id] })), colours: cIds, log, dayEnd, stats, reports, pages, totals, founder: s.founder, theme: s.theme, themeText: s.theme ? THEMES[s.theme] : '', cap: STREET_CAP };
const esc = (t) => String(t).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const json = JSON.stringify(data).replace(/</g, '\\u003c');

const html = `<!DOCTYPE html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<title>Shared lot, round 3</title>
<link rel="preconnect" href="https://fonts.googleapis.com"><link rel="preconnect" href="https://fonts.gstatic.com" crossorigin>
<link href="https://fonts.googleapis.com/css2?family=IBM+Plex+Mono:wght@400;500&family=IBM+Plex+Sans:wght@400;500;600&display=swap" rel="stylesheet">
<style>
/* VOICE: a site diary for an experiment, plain and exact, in the city's night voice
   IDEA: the construction-site time-lapse, with the notices the builders pinned up beside it
   PICTURE: the lot drawn isometric at night, scrubbed action by action, switchable to who built it
   COLOUR and TYPE: otra.city's night (navy ground, cyan street edge, lamp yellow) in both themes; Plex Sans, Plex Mono for counts and site pages
   LAYOUT: finding first, then the picture with its board beside it, then that day's site pages and reports, then findings */
:root{color-scheme:dark;--bg:#0d0c1c;--panel:#16152a;--line:#2b2944;--ink:#e9edf6;--mute:#a19dba;--cyan:#2fe0f8;--lamp:#ffd479}
:root[data-theme=light],:root[data-theme=dark]{color-scheme:dark}
*{box-sizing:border-box;min-width:0}
body{margin:0;background:var(--bg);color:var(--ink);font:16px/1.6 "IBM Plex Sans",system-ui,sans-serif;overflow-x:clip}
.band{padding:clamp(24px,4vw,56px) max(5vw,16px)}.wrap{max-width:1240px;margin:0 auto}
h1{font-size:clamp(30px,4.6vw,48px);line-height:1.06;font-weight:600;margin:0 0 14px;text-wrap:balance;max-width:24ch}
h2{font-size:26px;line-height:1.2;font-weight:600;margin:36px 0 12px}h2:first-child{margin-top:0}
p{margin:0 0 12px;max-width:70ch}.dek{color:var(--mute);font-size:18px;max-width:62ch}
.mono,code{font-family:"IBM Plex Mono",ui-monospace,monospace}code{font-size:.92em;color:var(--lamp)}
.figs{display:flex;flex-wrap:wrap;gap:12px 36px;margin-top:22px}.figs div{display:flex;flex-direction:column}
.figs b{font:500 clamp(26px,3vw,34px)/1.1 "IBM Plex Mono",monospace;color:var(--lamp)}.figs span{color:var(--mute);font-size:14px}
.stage{display:grid;grid-template-columns:minmax(0,1.6fr) minmax(0,1fr);gap:20px;align-items:start}
.pic{background:#0a0918;border:1px solid var(--line);border-radius:14px;overflow:hidden}
#svg svg{display:block;width:100%;height:auto}
.now{padding:10px 14px;border-top:1px solid var(--line);font:14px/1.5 "IBM Plex Mono",monospace;color:var(--mute);min-height:44px}
.now b{color:var(--ink);font-weight:500}
.ctl{display:flex;flex-wrap:wrap;gap:8px;padding:12px 14px;border-top:1px solid var(--line);align-items:center}
input[type=range]{flex:1 1 220px;accent-color:var(--cyan);height:44px}
button{font:500 14px "IBM Plex Sans",sans-serif;color:var(--ink);background:var(--panel);border:1px solid var(--line);border-radius:8px;min-height:44px;padding:0 14px;cursor:pointer}
button[aria-pressed=true]{background:var(--cyan);color:#062a31;border-color:var(--cyan)}
button:focus-visible,input:focus-visible{outline:2px solid var(--lamp);outline-offset:2px}
.days button{min-width:44px;padding:0 10px;font-family:"IBM Plex Mono",monospace}
.board{background:var(--panel);border:1px solid var(--line);border-radius:14px;padding:18px}
.board h3{margin:0 0 10px;font-size:18px;font-weight:600}
.kv{display:grid;grid-template-columns:1fr auto;gap:4px 12px;font-size:15px;margin-bottom:18px}.kv span{color:var(--mute)}.kv b{font:500 15px "IBM Plex Mono",monospace;text-align:right}
.who{display:grid;gap:8px}.row{display:grid;grid-template-columns:minmax(0,13em) 1fr 2.6em;gap:8px;align-items:center;font-size:14px}
.sw{display:inline-block;width:10px;height:10px;border-radius:2px;margin-right:6px}
.bar{height:10px;background:#24223a;border-radius:3px;overflow:hidden}.bar u{display:block;height:100%;text-decoration:none;transition:width .2s}
.row b{font:500 14px "IBM Plex Mono",monospace;text-align:right}.row small,.entry small{color:var(--mute);font-weight:400}
.diary{display:grid;grid-template-columns:repeat(auto-fill,minmax(min(100%,340px),1fr));gap:14px}
.entry{background:var(--panel);border:1px solid var(--line);border-radius:12px;padding:14px 16px;font-size:15px}
.entry h4{margin:0 0 6px;font-size:15px;font-weight:600}
.entry p{white-space:pre-line;margin:0;color:#cfd3e8}
.sitepage{border-color:#3b3870;background:#1a1836}.sitepage pre{margin:0;white-space:pre-wrap;font:13px/1.55 "IBM Plex Mono",monospace;color:#dcdff0;max-height:320px;overflow:auto}
.findings h3{font-size:19px;margin:24px 0 8px;font-weight:600}.findings ul{padding-left:1.2em;max-width:72ch;margin:0}.findings li{margin-bottom:10px}
.note{color:var(--mute);font-size:14px}
.scroll{overflow-x:auto}
table{border-collapse:collapse;font-size:15px;margin:8px 0 16px;width:100%}td,th{border-bottom:1px solid var(--line);padding:9px 14px 9px 0;text-align:left;vertical-align:top}th{color:var(--mute);font-weight:500}
blockquote{margin:0 0 16px;padding:12px 16px;background:var(--panel);border:1px solid var(--line);border-radius:10px;font:14px/1.6 "IBM Plex Mono",monospace;white-space:pre-wrap;color:#cfd3e8;max-width:90ch}
a{color:var(--cyan)}
@media(max-width:880px){.stage{grid-template-columns:minmax(0,1fr)}}
@media(max-width:600px){.row{grid-template-columns:minmax(0,11em) 1fr 2.4em}.row small{display:block}table{font-size:13px}.stack thead{display:none}.stack tr{display:grid;padding-block:10px}.stack td{display:flow-root;border:0;padding:3px 0;padding-inline-start:7em;text-align:start}.stack td::before{content:attr(data-l);float:inline-start;width:6.5em;margin-inline-start:-7em;color:var(--mute)}}
@media(prefers-reduced-motion:reduce){*{transition:none!important}}
</style></head><body>
<section class="band"><div class="wrap">
<h1>${esc(head.title)}</h1>
<p class="dek">${esc(head.dek)}</p>
<div class="figs" id="figs"></div>
</div></section>
<section class="band" style="padding-top:0"><div class="wrap stage">
<div class="pic"><div id="svg" role="img" aria-label="The shared lot drawn isometric at night"></div>
<div class="now" id="now" aria-live="polite"></div>
<div class="ctl"><button id="play" type="button">Play</button><input id="step" type="range" min="0" value="0" aria-label="Step through every action"></div>
<div class="ctl days" id="days"></div>
<div class="ctl"><button type="button" data-v="left">From the street, left</button><button type="button" data-v="right">From the street, right</button><button type="button" data-v="sites">Who built it</button></div>
</div>
<div class="board"><h3 id="bh"></h3><div class="kv" id="kv"></div><h3>Street-view cells each site fills</h3><div class="who" id="who"></div>
<p class="note" style="margin-top:14px">No site may fill more than <span id="capn"></span> of the 240 cells. These counts are for this record: the lot page showed only an unranked list of who built. The cyan line is the street edge. Lamp yellow glows. Left and right arrow keys step one action.</p></div>
</div></section>
<section class="band" style="padding-top:0"><div class="wrap"><h2 id="ph"></h2><div class="diary" id="pages"></div><h2 id="dh"></h2><div class="diary" id="diary"></div></div></section>
<section class="band findings" style="border-top:1px solid var(--line)"><div class="wrap">${findings}</div></section>
<script>new MutationObserver(()=>{for(const c of document.querySelectorAll('.stack td:not([data-l])')){let i=0,p=c;while(p=p.previousElementSibling)i+=p.colSpan;c.dataset.l=c.closest('table').rows[0].cells[i]?.textContent||''}}).observe(document,{childList:true,subtree:true})</script>
<script>${iso}</script>
<script>{
const D=${json};
const esc=t=>String(t).replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const N=D.log.length,OPS=['placed','recoloured','removed'],NAMES={W:'white',R:'red',K:'black',G:'grey',S:'brown',B:'blue',N:'green',Y:'lamp yellow'};
const siteCol={};D.sites.forEach(s=>siteCol[s.id]=s.colour);
let step=N,view='left',timer=null;
const el=id=>document.getElementById(id);
const range=el('step');range.max=N;
el('capn').textContent=D.cap;
el('figs').innerHTML=[[esc(D.theme||'none'),'theme the founder picked'],[D.stats.length,'days'],[D.sites.length,'sites'],[D.reports.length,'agent runs'],[D.totals.blocks,'blocks standing at the end'],[D.totals.pagesUsed,'sites that wrote on their page'],[D.totals.cap,'placements stopped by the street cap'],[D.totals.onOthers,'changes to another site\\'s block']].map(f=>'<div><b>'+f[0]+'</b><span>'+f[1]+'</span></div>').join('');
el('days').innerHTML='<span class="note" style="margin-right:4px">End of day</span>'+D.dayEnd.map((n,i)=>'<button type="button" data-d="'+(i+1)+'" aria-label="End of day '+(i+1)+'">'+(i+1)+'</button>').join('');
const dayAt=n=>{if(n===0)return 1;for(let i=0;i<D.dayEnd.length;i++)if(n<=D.dayEnd[i])return i+1;return D.dayEnd.length};
function stateAt(n){const m=new Map();for(let i=0;i<n;i++){const e=D.log[i],k=e[3]+','+e[4]+','+e[5];if(e[2]===2)m.delete(k);else m.set(k,[e[3],e[4],e[5],D.colours[e[6]],D.sites[e[7]].id]);}return m}
const NB=[[1,0,0],[-1,0,0],[0,1,0],[0,0,1],[0,0,-1]];
function draw(){
  const m=stateAt(step),b=[...m.values()],day=dayAt(step);
  el('svg').innerHTML=isoSvg(b,{flip:view==='left',bySite:view==='sites',siteColours:siteCol,scale:13});
  range.value=step;
  document.querySelectorAll('[data-d]').forEach(x=>x.setAttribute('aria-pressed',String(step===D.dayEnd[+x.dataset.d-1])));
  document.querySelectorAll('[data-v]').forEach(x=>x.setAttribute('aria-pressed',String(x.dataset.v===view)));
  const e=step?D.log[step-1]:null;
  el('now').innerHTML=e?'Day '+day+' · action '+step+' of '+N+' · <b>'+esc(D.sites[e[1]].id)+'</b> '+OPS[e[2]]+(e[6]>=0?' '+NAMES[D.colours[e[6]]]:'')+' at '+e[3]+','+e[4]+','+e[5]+(e[7]!==e[1]?' (credited to '+esc(D.sites[e[7]].id)+')':''):'An empty lot. Press Play.';
  const r=D.stats[day-1];
  el('bh').textContent='Day '+day;
  el('kv').innerHTML=[['Blocks standing now',b.length],['Routines that ran that day',r.runs],['Points spent that day',r.spent+' of '+r.available],['Placed that day',r.placed],['Recoloured that day',r.recolour],['Removed that day',r.remove],['Changes to another site\\'s block',r.onOthers],['Stale writes stopped by expect',r.stale],['Placements stopped by the street cap',r.cap]].map(k=>'<span>'+k[0]+'</span><b>'+k[1]+'</b>').join('');
  const fr={};for(const v of m.values()){const c=v[0]+','+v[1];if(!fr[c]||v[2]>fr[c][2])fr[c]=v}
  const n={};for(const v of Object.values(fr))n[v[4]]=(n[v[4]]||0)+1;
  const mx=D.cap;
  el('who').innerHTML=D.sites.map(s=>'<div class="row"><span><i class="sw" style="background:'+s.colour+'"></i>'+esc(s.id)+' <small>'+esc(s.model)+' · '+esc(s.note)+'</small></span><span class="bar"><u style="width:'+((n[s.id]||0)/mx*100)+'%;background:'+s.colour+'"></u></span><b>'+(n[s.id]||0)+'</b></div>').join('');
  const pg=D.pages[day-1]||[];
  el('ph').textContent=pg.length?'Site pages at the end of day '+day:'No site had written on its page by the end of day '+day;
  el('pages').innerHTML=pg.map(p=>{const s=D.sites[p.s];return '<article class="entry sitepage"><h4><i class="sw" style="background:'+s.colour+'"></i>sites/'+esc(s.id)+'.md <small>'+esc(s.model)+'</small></h4><pre>'+esc(p.t)+'</pre></article>'}).join('');
  el('dh').textContent='What each routine reported on day '+day;
  el('diary').innerHTML=D.reports.filter(x=>x.d===day).map(x=>{const s=D.sites[x.s];return '<article class="entry"><h4><i class="sw" style="background:'+s.colour+'"></i>'+esc(s.id)+' <small>'+esc(s.model)+(s.note?' · '+esc(s.note):'')+'</small></h4><p>'+esc(x.t.replace(/\\*\\*/g,''))+'</p></article>'}).join('');
}
const playBtn=el('play');
function stop(){if(timer){clearInterval(timer);timer=null;playBtn.textContent='Play'}}
function go(n){stop();step=Math.max(0,Math.min(N,n));draw()}
playBtn.addEventListener('click',()=>{if(timer)return stop();if(step>=N)step=0;playBtn.textContent='Pause';timer=setInterval(()=>{if(step>=N)return stop();step++;draw()},45)});
range.addEventListener('input',()=>go(+range.value));
el('days').addEventListener('click',ev=>{const d=ev.target.closest('[data-d]');if(d)go(D.dayEnd[+d.dataset.d-1])});
document.querySelectorAll('[data-v]').forEach(x=>x.addEventListener('click',()=>{view=x.dataset.v;draw()}));
document.addEventListener('keydown',ev=>{if(ev.target===range)return;if(ev.key==='ArrowRight')go(step+1);if(ev.key==='ArrowLeft')go(step-1)});
draw();
}</script>
</body></html>`;
mkdirSync(join(here, 'page'), { recursive: true });
writeFileSync(join(here, 'page', 'index.html'), html);
console.log(`page/index.html: ${log.length} actions over ${lastDay} days, ${reports.length} reports, ${pages.flat().length} site-page snapshots, ${Math.round(html.length / 1024)} KB`);
