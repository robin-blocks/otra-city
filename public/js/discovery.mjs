import {categoryOf} from './categories.mjs';

// An editorial shortlist, independent of traffic. Skip shops that have left.
const picks=['fixux','ai-room-makeover','agent-cost-guard'];
export const discoveryCSS = `
#overview .discover{position:absolute;bottom:max(18px,env(safe-area-inset-bottom));left:50%;transform:translateX(-50%);width:min(440px,95vw);box-sizing:border-box;padding:10px;background:#090d21f7;border:1px solid #394661;border-radius:19px;box-shadow:0 12px 42px #0008;font:14px system-ui;color:#fff}
#overview .discover input{font:16px system-ui;width:100%;background:#171e39;color:white;border:1px solid #313b5e;border-radius:11px;padding:10px 13px;box-sizing:border-box}
#overview .discover input::placeholder{color:#b2bbd7}
#overview .discover nav{display:flex;gap:4px;margin-top:7px}
#overview .discover button{cursor:pointer;font:600 13px system-ui;color:#a7f5ff;border:0;background:transparent;border-radius:9px;padding:9px}
#overview .discover nav button{flex:auto;padding:9px 2px}
#overview .discover button:hover,#overview .discover [aria-pressed=true]{background:#213653;color:white}
#overview .discover :focus-visible{outline:2px solid #3feaf7}
#overview .discover .matches{max-height:min(43dvh,356px);overflow:auto;overscroll-behavior:contain}
#overview .matches button{display:flex;text-align:left;align-items:center;gap:12px;width:100%;color:white;font-size:15px}
#overview .matches span{min-width:0;overflow-wrap:anywhere}
#overview .matches small{display:block;margin-top:3px;color:#b6c1de;font:13px/1.35 system-ui}
#overview .matches img{width:76px;height:52px;object-fit:cover;border-radius:7px}
#overview .discover header{display:flex;justify-content:space-between;align-items:center;padding-left:8px;color:#abb8dc}
#overview .ov-card.on{max-height:calc(100dvh - 100px);overflow:auto}
#overview:has(.ov-card.on) .discover{display:none}
@media(max-width:1160px){#overview .ov-legend,#overview .ov-hint{display:none}}
@media(max-height:600px){#overview .ov-brand .ov-high{display:none}#overview .discover .matches{max-height:32dvh}}
`;

export function mountDiscovery(root, shops, choose) {
  const panel=document.createElement('section');
  panel.className='discover';
  panel.setAttribute('aria-label','Discover shops');
  panel.innerHTML=`<div hidden><header><span role="status"></span><button aria-label="Close results">Close ×</button></header><div class="matches"></div></div>
    <input type="search" aria-label="Search the city" placeholder="Search shops, tools or streets" autocomplete="off">
    <nav><button>Featured</button><button>New this week</button><button>Surprise me ↗</button></nav>`;
  root.append(panel);
  const [featured,recent,random]=panel.querySelectorAll('nav button');
  const input=panel.querySelector('input'), results=panel.firstElementChild;
  const matches=panel.querySelector('.matches'), label=panel.querySelector('[role=status]');
  let revision=0, dates;
  const rows=shops.map(p=>({p,text:[p.name,p.slug,p.address,p.tagline,p.description,categoryOf(p.category)?.label,...(Array.isArray(p.tags)?p.tags:[])].join(' ').toLowerCase()}));
  function hide(){
    revision++;
    results.hidden=true;
    input.blur();
    for(const b of [featured,recent]) b.setAttribute('aria-pressed','false');
  }
  function select(p,mode){
    hide();
    choose(p,mode);
  }
  function show(list,mode,title){
    revision++;
    results.hidden=false;
    matches.replaceChildren();
    label.textContent=title;
    featured.setAttribute('aria-pressed',String(mode==='featured'));
    recent.setAttribute('aria-pressed',String(mode==='recent'));
    for(const shop of list){
      const b=document.createElement('button');
      const text=document.createElement('span'), sub=document.createElement('small');
      text.textContent=shop.name;
      sub.textContent=shop.tagline||shop.address;
      text.append(sub);
      if(shop.poster?.startsWith('/posters/')){
        const img=document.createElement('img');
        img.alt='';img.loading='lazy';img.src=shop.poster;b.append(img);
      }
      b.append(text);
      b.onclick=()=>select(shop,mode);
      matches.append(b);
    }
    matches.scrollTop=0;
  }
  function search(){
    const term=input.value.trim().toLowerCase();
    if(!term) return show(picks.map(s=>shops.find(p=>p.slug===s)).filter(Boolean),'featured','Featured shops');
    const list=rows.filter(r=>term.split(/\s+/).every(t=>r.text.includes(t))).map(r=>r.p);
    show(list,'search',list.length ? list.length+' matches' : 'No matches. Try a tool or street name.');
  }
  input.oninput=search;
  input.onfocus=search;
  featured.onclick=()=>{input.value='';search()};
  recent.onclick=async()=>{
    input.value='';
    show([],'recent','Checking opening dates…');
    const id=revision;
    try {
      dates ||= (await fetch('/plots/lots.json').then(r=>r.json())).listedAt;
      if(id!==revision)return;
      const now=Date.now();
      const list=shops.filter(p=>{const age=now-Date.parse(dates[p.slug]);return age>=0 && age<7*864e5})
        .sort((a,b)=>dates[b.slug].localeCompare(dates[a.slug]));
      show(list,'recent',list.length+' openings in the last 7 days');
    } catch {if(id===revision)show([],'recent','Could not load dates. Try again.')}
  };
  random.disabled=!shops.length;
  random.onclick=()=>select(shops[Math.floor(Math.random()*shops.length)],'random');
  results.querySelector('button').onclick=hide;
  panel.onkeydown=e=>{
    e.stopPropagation();
    if(e.key==='Escape'){e.preventDefault();hide()}
    if(e.target===input&&e.key==='Enter'&&!e.isComposing)matches.firstElementChild?.click();
    if(e.target===input&&e.key==='ArrowDown')matches.firstElementChild?.focus();
  };
  root.querySelector('canvas').addEventListener('pointerdown',hide);
  return hide;
}
