// One random journey per browser tab. No site URL, account or user agent in events.
let current, expires;
export function journey() {
  if (current && expires > Date.now()) return current;
  current = null;
  try {
    const saved = JSON.parse(sessionStorage.getItem('city-start'));
    if (saved?.until > Date.now() && /^[a-f0-9]{24}$/.test(saved.id)) { expires = saved.until; return current = saved.id; }
  } catch {}
  try {
    current = Array.from(crypto.getRandomValues(new Uint8Array(12)), b => b.toString(16).padStart(2,'0')).join('');
    expires = Date.now()+86400000;
    sessionStorage.setItem('city-start', JSON.stringify({id:current, until:expires}));
  } catch {}
  return current;
}

const sent = new Set();
export function noteStart(step) {
  if (window.top !== window || navigator.webdriver ||
      !/^https:\/\/(www\.)?otra\.city$/.test(location.origin) || !journey()) return;
  const key = current + step;
  if (sent.has(key)) return;
  if (document.hidden) {
    document.addEventListener('visibilitychange', () => noteStart(step), {once:true});
    return;
  }
  sent.add(key);
  const endpoint = '/api/footfall?' + new URLSearchParams({start:journey(),step});
  try {
    if (!navigator.sendBeacon?.(endpoint)) fetch(endpoint,{method:'POST',keepalive:true}).catch(()=>{});
  } catch {}
}

export function welcome(root, count, redraw) {
  const sheet = document.createElement('section');
  sheet.className = 'city-start';
  sheet.setAttribute('aria-labelledby','city-title');
  sheet.innerHTML = `
    <button class="dismiss" aria-label="Dismiss introduction">×</button>
    <small>OTRA.CITY · ${count} PROJECTS</small>
    <h1 id="city-title">A city of real projects</h1>
    <p>Each shop is a project someone built. Tap a shop to see what it does, or open your own for free.</p>
    <a class="ov-btn" href="/claim">Get your free shopfront</a>
    <button class="explore">Explore the city →</button>`;
  root.append(sheet);
  const marker = document.createElement('button');
  marker.className = 'shop-marker';
  marker.textContent = 'View shop ↓';
  marker.hidden = true;
  root.append(marker);
  const help = document.createElement('button');
  help.className = 'ov-btn alt';
  help.textContent = 'How it works';
  root.querySelector('.ov-links').append(help);
  const seen = 'otra-intro-v1';
  function show() {
    root.classList.add('welcoming');
    noteStart('onboarding_viewed');
  }
  function hide(step) {
    if (!root.classList.contains('welcoming')) return;
    root.classList.remove('welcoming');
    try { localStorage.setItem(seen,'1'); } catch {}
    if (step) noteStart(step);
  }
  sheet.querySelector('a').onclick = () => hide('listing_selected');
  sheet.querySelector('.dismiss').onclick = () => { hide('dismissed'); root.querySelector('.ov-menu').focus(); };
  sheet.querySelector('.explore').onclick = () => { hide('explore_selected'); root.classList.add('exploring'); redraw(); };
  let first = true;
  try { first = !localStorage.getItem(seen); } catch {}
  if (first) show();
  return {help,show,hide,sheet,marker};
}

export const startCSS = `
#overview .shop-marker { display:none }
#overview:is(.welcoming,.exploring) .shop-marker:not([hidden]) {
  display:block; position:absolute; transform:translate(-50%,-100%); background:#65e9ff;
  color:#090d20; border:none; border-radius:24px; font:700 15px system-ui;
  min-height:44px; padding:0 16px; box-shadow:0 4px 16px #03051abb; cursor:pointer }
#overview.is-mobile.has-card .ov-actions [data-walk] { display:none }
#overview .city-start, #overview.welcoming :is(.discover,.ov-actions,.ov-feedback),
#overview.exploring .ov-feedback { display:none }
#overview.welcoming .city-start {
  display:block; position:absolute; bottom:max(10px,env(safe-area-inset-bottom)); left:50%; transform:translateX(-50%);
  width:min(420px,calc(100% - 20px)); box-sizing:border-box; max-height:calc(100dvh - 90px - env(safe-area-inset-bottom) - env(safe-area-inset-top));
  overflow:auto; overscroll-behavior:contain; touch-action:pan-y; padding:21px 20px 4px;
  border:1px solid #424568; border-radius:22px; background:linear-gradient(135deg,#171933,#090d20 70%);
  box-shadow:0 12px 46px #030413ae; font:16px/1.4 system-ui; color:white }
#overview .city-start small { color:#65e9ff; font:700 12px monospace; letter-spacing:1px }
#overview .city-start h1 { font:750 clamp(21px,6vw,26px)/1.12 system-ui; letter-spacing:-.6px; margin:12px 0 8px }
#overview .city-start p { margin:0 0 16px; color:#d3d8ee }
#overview .city-start .ov-btn { width:100%; min-height:50px; height:auto; padding:12px; white-space:normal; text-align:center }
#overview .city-start button { border:none; background:none; color:#65e9ff; cursor:pointer; min-height:46px; width:100%; font:600 15px system-ui }
#overview .city-start .dismiss { position:absolute; top:1px; right:3px; width:46px; font-size:24px; color:white }
#overview.is-mobile .ov-links { flex-wrap:wrap }
#overview .shop-start { display:flex; min-height:44px; align-items:center; color:#65e9ff; font:600 15px system-ui }
@media(max-height:500px) {
 #overview.welcoming .city-start { left:auto; right:10px; transform:none; width:min(52%,380px); padding:12px 16px 0 }
 #overview .city-start p { font-size:14px; margin-bottom:8px }
}
`;
