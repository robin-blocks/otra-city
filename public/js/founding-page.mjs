import {address, application, intake} from './founding-25.mjs';

const {via, href} = application(new URLSearchParams(location.search));
const el = id => document.getElementById(id);
function update(){
  const state = intake();
  el('status').textContent = {
    preview: 'Applications haven’t opened yet.',
    open: 'Applications are open.',
    closed: 'Applications have closed for this pilot.',
  }[state];
  el('contact').hidden = state !== 'open';
  el('address').textContent = address;
  el('email').href = href;
  el('cta').textContent = state === 'open' ? 'Apply to join ↓' : 'Read the pilot details ↓';
}
update();
window.addEventListener('pageshow', update);
document.addEventListener('visibilitychange', update);

// Same property as /claim. Keep the shop, raw query and mailto out of GA.
if(intake() === 'open' && !navigator.webdriver && /^(www\.)?otra\.city$/.test(location.hostname)){
  const id = 'G-ZTVR4HWLHL';
  const tag = document.createElement('script');
  tag.src = 'https://www.googletagmanager.com/gtag/js?id=' + id;
  window.dataLayer = window.dataLayer || [];
  function gtag(){window.dataLayer.push(arguments)}
  gtag('js',new Date());
  gtag('config',id,{
    anonymize_ip:true, page_referrer:'',
    page_location:'https://otra.city/founding-25?via='+via,
  });
  document.head.append(tag);
}
