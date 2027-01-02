const el=id=>document.getElementById(id);
const form=document.querySelector('form');
const button=form.querySelector('button');
const title=document.querySelector('h1');
const query=new URLSearchParams(location.search);
const slug=query.get('shop');
const notice=text=>{el('message').textContent=text};

async function init(){
  let action='request',token;
  if(location.hash){
    const params=new URLSearchParams(location.hash.slice(1));
    history.replaceState(null,'',location.pathname);
    action=params.has('stop')?'stop':'confirm';
    token=params.get(action);
    if(!/^[a-f0-9]{64}\.[a-f0-9]{64}$/.test(token))throw Error('Open the complete link from your email.');
    if(action==='stop'){
      title.textContent='Stop introductions?';
      el('intro').textContent='Remove this email and preferences for this shop. Your listing and weekly reports stay as they are.';
      button.textContent='Stop introductions';
    }else{
      title.textContent='Confirm introductions';
      el('intro').textContent='Tell us what makes a good match. We’ll check your connection to the shop and ask both sides before sharing contact details.';
      el('preferences').hidden=false;
      button.textContent='Confirm and opt in';
    }
  }else{
    if(!slug)throw Error('Choose a shop from the directory and open its introductions link.');
    const data=await fetch('/plots/index.json').then(r=>r.json());
    const shop=data.lots.find(p=>p.slug===slug && p.url && !p.notice && p.name!=='Listing withdrawn' && !/^https?:\/\/(www\.)?otra\.city([/?#]|$)/i.test(p.url));
    if(!shop)throw Error('This shop is unavailable.');
    el('shop').textContent=shop.name;
    el('back').href='/lot/'+shop.lot;
    el('back').textContent='Back to shop';
    el('signup').hidden=false;
    el('email').required=el('agree').required=true;
  }
  form.onsubmit=async event=>{
    event.preventDefault();
    button.disabled=true;
    notice('Working…');
    const body={flow:'introductions',action,token};
    if(action==='request')Object.assign(body,{slug,via:query.get('via'),email:el('email').value,consent:el('agree').checked});
    if(action==='confirm')Object.assign(body,{offer:el('offer').value,looking:el('looking').value,
      interests:Array.from(form.querySelectorAll('#preferences input:checked'),box=>box.value)});
    try{
      const res=await fetch('/api/weekly',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(body)});
      notice((await res.json()).message);
      if(res.ok){
        form.reset();
        form.hidden=true;
        title.textContent=action==='stop'?'Introductions stopped':action==='confirm'?'You’re signed up':'Check your email';
        el('intro').hidden=true;
      }
    }catch{notice('Could not connect. Please try again.')}
    finally{button.disabled=false}
  };
  form.hidden=false;
}
// Opening a second email link in this same tab can be a fragment-only navigation.
window.addEventListener('hashchange',()=>{if(location.hash)location.reload()});
init().catch(e=>notice(e.message));
