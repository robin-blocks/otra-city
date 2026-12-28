// No analytics or third-party scripts here. Fragments stay out of HTTP logs.
const el = id => document.getElementById(id);
const form = document.querySelector('form');
const button = form.querySelector('button');
const title = document.querySelector('h1');
const query = new URLSearchParams(location.search);
const slug = query.get('shop');
const params = new URLSearchParams(location.hash.slice(1));
const notice = text => {el('message').textContent = text};
async function init() {
  let payload;
  if(location.hash){
    const action = params.has('unsubscribe') ? 'unsubscribe' : 'confirm';
    const token = params.get(action);
    if(!/^[a-f0-9]{64}\.[a-f0-9]{64}$/.test(token))throw Error('Invalid email link. Open the complete link from your message.');
    payload = {action,token};
    const stop = action==='unsubscribe';
    title.textContent = stop ? 'Stop weekly reports?' : 'Confirm weekly reports';
    button.textContent = stop ? 'Unsubscribe' : 'Confirm subscription';
    if(stop)el('intro').textContent = 'Remove your email from this shop’s weekly reports. Other subscriptions stay as they are.';
  }else{
    if(!slug)throw Error('Choose a shop from the directory and open its weekly reports link.');
    const data = await fetch('/plots/index.json').then(r=>r.json());
    const p = data.lots.find(p=>p.slug===slug && !p.notice && p.name!=='Listing withdrawn');
    if(!p)throw Error('This shop is unavailable.');
    title.textContent = p.name+' weekly report';
    el('back').href='/lot/'+p.lot+'#stats';
    el('back').textContent='Back to shop activity';
    el('signup').hidden=false;
    el('email').required=el('agree').required=true;
  }
  form.onsubmit=async event=>{
    event.preventDefault();
    button.disabled=true;
    notice('Working…');
    try{
      const body=payload||{action:'subscribe',slug,via:query.get('via'),email:el('email').value,consent:el('agree').checked};
      const res=await fetch('/api/weekly',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(body)});
      const data=await res.json();
      notice(data.message);
      if(res.ok){
        form.reset();
        form.hidden=true;
        if(payload)history.replaceState(null,'',location.pathname);
      }
    }catch{notice('Could not connect. Please try again.')}
    finally{button.disabled=false}
  };
  form.hidden=false;
}
init().catch(e=>notice(e.message));
