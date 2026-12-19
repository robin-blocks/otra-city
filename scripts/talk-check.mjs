// The talk check: talking and solid people in the page, end to end.
//
// scripts/presence-check.mjs holds the server to earshot, limits and the log
// with bare sockets. This holds the page to what a visitor (or an agent
// reading screenshots) actually gets: the real presence server, the real
// page in headless Chrome, and a second visitor played by a socket here.
//
//   * the say box is up once the city is connected, and says how far you will
//     be heard and that what you say is kept, and anyone can play it back;
//   * a line said 4 m ahead is in "heard" with who, where and the words, and
//     in a bubble over the speaker's head, on screen; "heard" goes up the
//     left, clear of the middle of the view (walk test 4);
//   * a line typed in the say box reaches someone in earshot, is logged, and
//     the letters typed never walk you or open the map; a long one is said
//     whole, and one too long stays in the box with a note, never cut;
//   * a normal voice 18 m away is not heard, a loud one is;
//   * name tags: a typed name over its wearer's head with no mark, a
//     shop's signed name with the verified tick drawn after it, lines heard under the name worn, the
//     name button that puts yours on (and shows it, and over your own head
//     marked "you"), a name too long kept in its box, two people side by side
//     whose tags don't cover each other, and nobody's name or bubble seen
//     through a wall; a shop's agent opening the page with ?signed= wears
//     the shop's name, and keeps it through a reload;
//   * other people are solid: walking into one stops at their body, a click
//     walk goes round them, and someone who leaves is no longer in the way;
//   * walls muffle: through a wall a voice carries half as far, and is heard
//     as through a wall;
//   * marks: a number on the person in front of you and on a shop's door,
//     none behind a wall; clicking one walks you beside them, turned to
//     them, or outside the door, turned to it.
//
//   node scripts/talk-check.mjs [--port 8798]
import { spawn } from 'node:child_process';
import { createServer } from 'node:http';
import { generateKeyPairSync, sign } from 'node:crypto';
import { join } from 'node:path';
import { WebSocket } from 'ws';
import { serve } from '../lib/static-server.mjs';
import { launchChrome } from '../lib/headless-chrome.mjs';

const argv = process.argv.slice(2);
const arg = (n, d) => { const i = argv.indexOf(`--${n}`); return i >= 0 && argv[i + 1] ? argv[i + 1] : d; };
const PORT = Number(arg('port', '8798'));
const HERE = new URL('..', import.meta.url).pathname;
const wait = (ms) => new Promise((r) => setTimeout(r, ms));

const checks = [];
const check = (name, ok, detail = '') => {
  checks.push({ name, ok });
  console.log(`  ${ok ? 'PASS' : 'FAIL'}  ${name}${detail ? ` — ${detail}` : ''}`);
  return ok;
};

console.log(`talk check — presence on :${PORT}\n`);
// One shop, Tidepool, whose page publishes the key its agent signs with.
const SITES_PORT = PORT + 100;
const { publicKey, privateKey } = generateKeyPairSync('ed25519');
const keyHex = publicKey.export({ type: 'spki', format: 'der' }).subarray(-32).toString('hex');
const sitesSrv = createServer((req, res) => {
  if (req.url === '/plots/index.json') {
    res.setHeader('content-type', 'application/json');
    return res.end(JSON.stringify({ lots: [{ slug: 'tidepool', name: 'Tidepool', url: `http://127.0.0.1:${SITES_PORT}/tidepool` }] }));
  }
  res.setHeader('content-type', 'text/html');
  res.end(`<meta name="otra-city-lot-key" content="ed25519:${keyHex}">`);
});
await new Promise((r) => sitesSrv.listen(SITES_PORT, '127.0.0.1', r));
const signed = (site) => {
  const payload = JSON.stringify({ site, ts: new Date().toISOString(), for: 'presence' });
  return { payload, sig: sign(null, Buffer.from(payload, 'utf8'), privateKey).toString('hex') };
};
const srv = spawn(process.execPath, [join(HERE, 'server', 'presence.mjs')], {
  env: { ...process.env, PORT: String(PORT), TALK_LOG_DIR: '', SITES_URL: `http://127.0.0.1:${SITES_PORT}/plots/index.json` },
  stdio: ['ignore', 'pipe', 'pipe'] });
let srvOut = '';
srv.stdout.on('data', (b) => { srvOut += b; });

// The other visitor: a socket that says where it stands ten times a second
// and keeps everything it is sent.
function visitor(p) {
  const o = { p, got: [], id: null, ws: new WebSocket(`ws://127.0.0.1:${PORT}`) };
  o.ws.on('message', (d) => {
    let m;
    try { m = JSON.parse(d); } catch { return; }
    if (m.t === 'hi') o.id = m.id;
    o.got.push(m);
  });
  o.ws.on('error', () => {});
  o.timer = setInterval(() => { if (o.ws.readyState === 1) o.ws.send(JSON.stringify({ t: 'pos', p: o.p })); }, 100);
  o.say = (text, vol = 'normal') => o.ws.send(JSON.stringify({ t: 'say', text, vol }));
  o.wear = (msg) => o.ws.send(JSON.stringify({ t: 'name', ...msg }));
  o.leave = () => { clearInterval(o.timer); o.ws.close(); };
  return o;
}

let page = null;
let server = null;
try {
  // the server binds asynchronously
  for (let i = 0; i < 50; i++) {
    const ok = await new Promise((res) => {
      const ws = new WebSocket(`ws://127.0.0.1:${PORT}`);
      ws.on('message', () => { ws.close(); res(true); });
      ws.on('error', () => res(false));
    });
    if (ok) break;
    await wait(100);
  }

  let origin;
  ({ server, origin } = await serve(join(HERE, 'public')));
  page = await launchChrome({
    width: 1280, height: 720,
    // nothing off this machine (see scripts/qa-walkthrough.mjs)
    args: ['--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE 127.0.0.1, EXCLUDE localhost'],
  });
  const evx = (expr, ms = 60000) => page.evaluate(expr, { timeoutMs: ms });
  const call = (fn, a) => evx(`(${String(fn)})(${JSON.stringify(a === undefined ? null : a)})`);

  // Put the visitor somewhere and the camera 4.6 m behind them, by hand, as
  // the walkthrough does before every shot: where a bubble lands on screen,
  // and which way W walks, both follow the camera, and a camera left to come
  // to rest on its own does so differently from run to run.
  const place = (x, z, yaw, draw = false) => call((a) => {
    const p = window.__player, c = window.__city;
    p.pos.set(a.x, p.pos.y, a.z);
    p.vel.set(0, 0, 0);
    p.stopWalk('cancelled');
    p.yaw = a.yaw;
    p.avatar.group.rotation.y = a.yaw;
    const ty = p.pos.y + 1.15;
    p.followPos.set(a.x, ty, a.z);
    c.controls.target.set(a.x, ty, a.z);
    c.camera.position.set(a.x - Math.sin(a.yaw) * 4.6, ty + 1.2, a.z - Math.cos(a.yaw) * 4.6);
    c.controls.update();
    p.aimCamera();
    c.step(2, 1 / 60, a.draw);
    const cp = c.camera.position;
    return [cp.x, cp.y, cp.z].map((v) => +v.toFixed(2));
  }, { x, z, yaw, draw });

  const load = async (extra = '') => {
    await page.goto(`${origin}/?ws=ws://127.0.0.1:${PORT}&headless=1${extra}`);
    await evx(`(async () => {
      const t0 = Date.now();
      while (!document.getElementById('stats')?.dataset.load && Date.now() - t0 < 90000) await new Promise((r) => setTimeout(r, 150));
    })()`, 120000);
  };
  await load();
  // Stand at the origin facing +x, the clock stopped: the page moves only
  // when this script steps it, and each step sends where it stands.
  const stand = await call(async () => {
    window.__city.pause();
    // as the walkthrough does: with damping, where the camera comes to rest
    // depends on where it came from; and venues stay impostors
    window.__city.controls.enableDamping = false;
    for (const v of window.__city.venues.state()) window.__city.venues.forceTier(v.id, 0);
    window.__city.teleport({ x: 0, z: 0, yaw: Math.PI / 2 });
    for (let i = 0; i < 4; i++) { window.__city.step(2); await new Promise((r) => setTimeout(r, 120)); }
    const t0 = Date.now();
    while (!window.__presence.connected && Date.now() - t0 < 10000) await new Promise((r) => setTimeout(r, 100));
    window.__city.step(1);
    const box = document.getElementById('talk');
    return { y: window.__player.pos.y, connected: window.__presence.connected,
      shown: getComputedStyle(box).display !== 'none', note: box.querySelector('.say .note')?.textContent || '' };
  });
  check('the say box is up once the city is connected, and says how far you will be heard, that it is kept and that anyone can play it back',
    stand.connected && stand.shown && /10 m/.test(stand.note) && /kept/.test(stand.note) && /play it back/.test(stand.note), stand.note);
  const Y = stand.y;

  // --- hearing -------------------------------------------------------------
  const other = visitor([4, Y, 0, -Math.PI / 2]);
  await wait(400);
  const tick = (frames = 1, draw = true) => call(async (a) => {
    window.__city.step(a.frames, 1 / 60, a.draw);
    await new Promise((r) => setTimeout(r, 120));
    window.__city.step(1, 1 / 60, a.draw);
  }, { frames, draw });
  // Let the page run in real time for a while, a step every 50 ms: someone
  // else's avatar glides to where they last said they were (js/presence.js),
  // on the page's clock, and a stopped page would leave them half way.
  const settle = (ms = 800) => call(async (a) => {
    const t0 = performance.now();
    while (performance.now() - t0 < a.ms) {
      window.__city.step(1, 1 / 60, false);
      await new Promise((r) => setTimeout(r, 50));
    }
  }, { ms });
  // What is over people's heads, brought up to date without drawing: a
  // software-rendered frame can take long enough that a bubble's few seconds
  // run out between a line arriving and the check reading it.
  const look = () => call(() => { window.__city.step(1, 1 / 60, false); window.__talk.update(); });
  await tick();
  await place(0, 0, Math.PI / 2);
  await call(() => { window.__presence.on('heard', () => { window.__heardAt = performance.now(); }); });
  const tSay = Date.now();
  other.say('hello from the boulevard');
  await wait(400);
  // a bubble is drawn on the frame after its line arrives: wait for the line
  await call(async () => {
    const t0 = Date.now();
    while (!window.__talk.heard.some((l) => l.includes('hello from the boulevard')) && Date.now() - t0 < 5000) await new Promise((r) => setTimeout(r, 50));
  });
  const tWaited = Date.now();
  await look();
  const tTicked = Date.now();
  const heard = await call(() => {
    const b = document.querySelector('#bubbles .bubble');
    const r = b?.getBoundingClientRect();
    const c = window.__city.camera.position;
    const why = { bubbles: window.__talk.bubbles, sinceHeardMs: Math.round(performance.now() - window.__heardAt) };
    return { why, lines: window.__talk.heard, bubble: b?.textContent || null, cam: [c.x, c.y, c.z].map((v) => +v.toFixed(2)),
      shown: !!r && r.width > 0,
      cx: r ? (r.left + r.right) / 2 / innerWidth : null, top: r ? r.top : null, bottom: r ? r.bottom / innerHeight : null };
  });
  const said = heard.lines.at(-1) || '';
  check('a line said 4 m ahead is in "heard": who, where, the words',
    /^a visitor in [a-z ]+, 4 m ahead: “hello from the boulevard”$/.test(said), said);
  check('and in a bubble over the speaker\'s head, on screen',
    heard.bubble === 'hello from the boulevard' && heard.shown && Math.abs(heard.cx - 0.5) < 0.2 && heard.top >= 0 && heard.bottom < 0.7,
    heard.bubble ? `centre ${heard.cx?.toFixed(2)}, bottom ${heard.bottom?.toFixed(2)}, camera at ${heard.cam}`
      : `no bubble: ${JSON.stringify(heard.why)}; waited ${tWaited - tSay} ms, then ${tTicked - tWaited} ms`);

  // --- name tags -----------------------------------------------------------
  other.wear({ name: 'Rosa' });
  await wait(400);
  await tick();
  other.say('hello again');
  await wait(400);
  await look();
  const tagged = await call(() => {
    const over = [...document.querySelectorAll('#bubbles .over')].find((o) => o.style.display !== 'none' && o.querySelector('.bubble:not([hidden])'));
    const t = over?.querySelector('.tag:not([hidden])')?.getBoundingClientRect();
    const b = over?.querySelector('.bubble:not([hidden])')?.getBoundingClientRect();
    return { heads: window.__talk.heads, line: window.__talk.heard.at(-1), tag: t && [t.top, t.bottom, t.width], bubble: b && [b.top, b.bottom] };
  });
  const rosa = tagged.heads.find((h) => h.id === other.id);
  check('a name typed by its wearer is over their head, with no mark after it', rosa?.tag === 'Rosa' && rosa.alpha === 1, JSON.stringify(rosa));
  check('their line is heard under it, its bubble over the tag',
    /^Rosa, 4 m ahead: “hello again”$/.test(tagged.line) && !!tagged.tag && !!tagged.bubble && tagged.bubble[1] <= tagged.tag[0] + 1,
    `${tagged.line}; bubble ${JSON.stringify(tagged.bubble)}, tag ${JSON.stringify(tagged.tag)}`);
  // just behind Rosa and a little to one side: on screen, over their heads,
  // the two would be in one place
  const shop = visitor([5, Y, 0.4, -Math.PI / 2]);
  await wait(300);
  shop.wear(signed('tidepool'));
  await wait(500);
  await tick();
  const shopHead = (await call(() => window.__talk.heads)).find((h) => h.id === shop.id);
  // the tick is a badge, drawn; its ✓ is there for reading as text, unseen
  const badge = await call((id) => {
    const tag = document.querySelector(`#bubbles .over[data-id="${id}"] .tag`);
    const svg = tag?.querySelector('.verified svg')?.getBoundingClientRect();
    const sr = tag?.querySelector('.verified .sr')?.getBoundingClientRect();
    return { svg: svg && [svg.width, svg.height], sr: sr && [sr.width, sr.height], text: tag?.innerText };
  }, shop.id);
  check('a shop\'s agent, signed with the key on its page, wears the shop\'s name with the verified tick drawn after it',
    shopHead?.tag === 'Tidepool ✓' && badge.svg?.[0] >= 10 && badge.svg?.[1] >= 10 && badge.sr?.[0] < 1 && badge.text === 'Tidepool ✓',
    JSON.stringify({ shopHead, badge }));
  const side = await call(() => [...document.querySelectorAll('#bubbles .over')].filter((o) => o.style.display !== 'none')
    .map((o) => { const r = o.getBoundingClientRect(); return { id: o.dataset.id, r: [r.left, r.top, r.right, r.bottom].map((v) => +v.toFixed(1)) }; }));
  const [s1, s2] = side.filter((o) => o.id === other.id || o.id === shop.id).map((o) => o.r);
  check('two people side by side: what is over one head never covers the other\'s',
    !!s1 && !!s2 && s1[0] < s2[2] && s2[0] < s1[2] && (s1[3] <= s2[1] + 0.5 || s2[3] <= s1[1] + 0.5),
    JSON.stringify(side));
  const worn = await call(async () => {
    const me = document.querySelector('#talk .say .me');
    const before = me.textContent;
    me.click();
    const form = document.querySelector('#talk .wear');
    const input = form.querySelector('input');
    const opened = !form.hidden && document.activeElement === input;
    input.value = 'Robin';
    form.requestSubmit();
    await new Promise((r) => setTimeout(r, 400));
    window.__city.step(1);
    return { before, opened, closed: form.hidden, button: me.textContent,
      mine: window.__talk.heads.find((h) => h.id === window.__presence.me)?.tag };
  });
  const page_id = await call(() => window.__presence.me);
  const toldRobin = other.got.some((m) => m.t === 'peers' && m.peers.some((e) => e[0] === page_id && e[2]?.name === 'Robin'));
  check('the name button puts a typed name on: the button shows it, so does your own head, marked "you", and people near are told it',
    worn.before === 'wear a name' && worn.opened && worn.closed && worn.button === 'Robin' && worn.mine === 'you Robin' && toldRobin,
    JSON.stringify({ ...worn, toldRobin }));
  const refusedName = await call(async () => {
    document.querySelector('#talk .say .me').click();
    const form = document.querySelector('#talk .wear');
    form.querySelector('input').value = 'tide pool';
    form.requestSubmit();
    await new Promise((r) => setTimeout(r, 400));
    window.__city.step(1);
    return { line: window.__talk.heard.at(-1), button: document.querySelector('#talk .say .me').textContent };
  });
  check('a shop\'s name cannot be typed, and the page says why', /^name not worn: "tide pool" is a shop's name/.test(refusedName.line) && refusedName.button === 'Robin',
    JSON.stringify(refusedName));
  // @name (2026-12-18): a line with @ and the name you wear calls you, in any
  // case: its line says "to you" and turns yellow, its bubble glows. A longer
  // name that only starts with yours doesn't call you.
  const heardLine = (bit) => call(async (bit) => {
    const t0 = Date.now();
    const li = () => [...document.querySelectorAll('#talk .heard li')].find((l) => l.textContent.includes(bit));
    while (!li() && Date.now() - t0 < 5000) await new Promise((r) => setTimeout(r, 50));
    window.__city.step(1);
    const b = [...document.querySelectorAll('#bubbles .bubble')].find((x) => !x.hidden && x.textContent.includes(bit));
    return { line: li()?.textContent, yellow: !!li()?.classList.contains('mention'), glows: !!b?.classList.contains('mention') };
  }, bit);
  await new Promise((r) => setTimeout(r, 2100));
  other.say('@robin, over here by the pile');
  const calledMe = await heardLine('over here by the pile');
  await new Promise((r) => setTimeout(r, 2100));
  other.say('@Robinson, not you');
  const notMe = await heardLine('not you');
  check('"@name" calls whoever wears it: on their screen the line says "to you" and is yellow, and the bubble glows',
    /^Rosa, .*, to you: “@robin, over here by the pile”$/.test(calledMe.line || '') && calledMe.yellow && calledMe.glows,
    JSON.stringify(calledMe));
  check('and a longer name that only starts with yours does not call you',
    !!notMe.line && !/to you/.test(notMe.line) && !notMe.yellow && !notMe.glows, JSON.stringify(notMe));
  const longName = await call(async () => {
    const me = document.querySelector('#talk .say .me');
    me.click();
    const form = document.querySelector('#talk .wear');
    form.querySelector('input').value = 'Robin of the Long Boulevard Walk';
    form.requestSubmit();
    await new Promise((r) => setTimeout(r, 300));
    const note = form.querySelector('.note');
    const out = { open: !form.hidden, kept: form.querySelector('input').value, note: note.textContent, warn: note.classList.contains('warn'), button: me.textContent };
    me.click();
    return out;
  });
  check('a name too long stays in its box with a note saying so, never cut and worn',
    longName.open && longName.warn && /too long: 32 characters/.test(longName.note) && longName.kept === 'Robin of the Long Boulevard Walk' && longName.button === 'Robin',
    JSON.stringify(longName));
  const walled = await call(async () => {
    const T = window.__city.world.THREE, p = window.__player;
    const others = () => window.__talk.heads.filter((h) => h.id !== window.__presence.me).length;
    const before = others();
    const wall = new T.Mesh(new T.BoxGeometry(0.3, 5, 8), new T.MeshBasicMaterial());
    wall.position.set(2, p.pos.y + 2.5, 0);
    wall.updateMatrixWorld();
    p.all.push(wall);
    await new Promise((r) => setTimeout(r, 300));
    window.__city.step(1);
    const behind = others();
    // the world's list may have been rebuilt meanwhile (venues): take out
    // only the wall, never whatever is last
    if (p.all.includes(wall)) p.all.splice(p.all.indexOf(wall), 1);
    await new Promise((r) => setTimeout(r, 300));
    window.__city.step(1);
    return { before, behind, after: others() };
  });
  check('nobody\'s name or bubble is seen through a wall', walled.before === 2 && walled.behind === 0 && walled.after === 2, JSON.stringify(walled));
  shop.leave();

  // --- saying --------------------------------------------------------------
  const typed = await call(async () => {
    const at = [window.__player.pos.x, window.__player.pos.z];
    dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', code: 'Enter', bubbles: true }));
    const input = document.querySelector('#talk .say input');
    const focused = document.activeElement === input;
    const text = 'map was here';
    for (const ch of text) {
      const code = ch === ' ' ? 'Space' : `Key${ch.toUpperCase()}`;
      input.dispatchEvent(new KeyboardEvent('keydown', { key: ch, code, bubbles: true }));
      input.value += ch;
    }
    window.__city.step(30, 1 / 60, false);
    const keys = [...window.__player.keys];
    const map = !!document.getElementById('overview');
    const moved = Math.hypot(window.__player.pos.x - at[0], window.__player.pos.z - at[1]);
    for (const ch of text) input.dispatchEvent(new KeyboardEvent('keyup', { key: ch, code: ch === ' ' ? 'Space' : `Key${ch.toUpperCase()}`, bubbles: true }));
    input.form.requestSubmit();
    return { focused, keys, map, moved, after: document.activeElement === input, left: input.value };
  });
  check('Enter opens the say box, and the letters typed in it never walk you or open the map',
    typed.focused && !typed.keys.length && !typed.map && typed.moved < 0.01,
    `focused ${typed.focused}, keys [${typed.keys}], map ${typed.map}, moved ${typed.moved.toFixed(3)} m`);
  await wait(400);
  await tick();
  const mine = await call(() => window.__talk.heard.at(-1));
  const got = other.got.find((m) => m.t === 'heard' && m.text === 'map was here');
  check('a line said in the box reaches someone in earshot, and you see it said, and the box is cleared for walking',
    !!got && mine === 'you: “map was here”' && !typed.after && typed.left === '',
    `${got ? 'heard 4 m away' : 'not heard'}; page shows ${mine}`);
  check('and it is in the log', /TALK .*"text":"map was here"/.test(srvOut));
  const words = (n) => Array.from({ length: n }, (_, i) => `word${i}`).join(' ');
  const long = await call(async (a) => {
    const input = document.querySelector('#talk .say input');
    const note = document.querySelector('#talk .say .note');
    input.value = a.ok;
    input.dispatchEvent(new Event('input'));
    input.form.requestSubmit();
    const left = input.value;
    input.value = a.over;
    input.dispatchEvent(new Event('input'));
    input.form.requestSubmit();
    const out = { left, kept: input.value === a.over, note: note.textContent, warn: note.classList.contains('warn') };
    input.value = '';
    input.dispatchEvent(new Event('input'));
    input.blur();
    return out;
  }, { ok: words(50), over: words(80) });
  await wait(400);
  await tick();
  const wholeLine = other.got.find((m) => m.t === 'heard' && m.text.startsWith('word0'));
  check(`a long line (${words(50).length} characters) is said whole; one too long (${words(80).length}) stays in the box, with a note saying so`,
    wholeLine?.text === words(50) && long.left === '' && long.kept && long.warn && /too long to say/.test(long.note)
      && !other.got.some((m) => m.t === 'heard' && m.text.endsWith('word79')),
    `${wholeLine ? `heard ${wholeLine.text.length} characters` : 'not heard'}; ${long.note}`);
  const layout = await call(() => {
    const l = document.querySelector('#talk .heard').getBoundingClientRect();
    const m = document.getElementById('minimap')?.getBoundingClientRect();
    return { l: [l.left, l.top, l.right, l.bottom].map(Math.round), m: m && [m.left, m.top, m.right, m.bottom].map(Math.round), w: innerWidth };
  });
  check('"heard" goes up the left, clear of the middle of the view, above the minimap',
    layout.l[2] > layout.l[0] && layout.l[2] < layout.w * 0.4 && (!layout.m || layout.l[3] <= layout.m[1] + 1),
    JSON.stringify(layout));

  // --- earshot -------------------------------------------------------------
  other.p = [18, Y, 0, -Math.PI / 2];
  await wait(400);
  await tick();
  other.say('can you hear me');
  other.say('CAN YOU HEAR ME NOW', 'loud');
  await wait(400);
  await tick();
  const far = await call(() => window.__talk.heard);
  check('a normal voice 18 m away is not heard, a loud one is',
    !far.some((l) => l.includes('can you hear me')) && /18 m ahead, loudly: “CAN YOU HEAR ME NOW”$/.test(far.at(-1) || ''),
    far.at(-1));
  await settle(400);
  await tick();
  const farTag = (await call(() => window.__talk.heads)).find((h) => h.id === other.id);
  check('a name tag 18 m away is fading (gone by 25 m)', !!farTag && farTag.alpha > 0.5 && farTag.alpha < 0.9, JSON.stringify(farTag));

  // --- solid people --------------------------------------------------------
  other.p = [2, Y, 0, -Math.PI / 2];
  // 16 m to come in from: on a slow page 800 ms left them short (at 2.17)
  await settle(1600);
  await place(0, 0, Math.PI / 2);
  const bump = await call(() => {
    const p = window.__player;
    window.__city.step(2, 1 / 60, false);
    // where their body stands while it is walked into: a stepped page puts
    // people's bodies in place once per step() call, after its frames, and
    // they may still be gliding the last centimetres in from 18 m
    const body = p.people[0] ? [p.people[0].position.x, p.people[0].position.z] : null;
    p.keys.add('KeyW');
    window.__city.step(180, 1 / 60, false);
    p.keys.delete('KeyW');
    const stop = p.pos.x;
    p.walkTo(4, 0);
    const plan = p.goal?.path?.length || 1;
    let nearest = 99;
    for (let i = 0; i < 60; i++) {
      window.__city.step(10, 1 / 60, false);
      nearest = Math.min(nearest, Math.hypot(p.pos.x - 2, p.pos.z));
    }
    return { body, stop, plan, nearest, end: [p.pos.x, p.pos.z], last: p.lastWalk };
  });
  // their body is 0.5 m across and the visitor's 0.56 m: 0.53 m centre to centre
  const gap = bump.body ? bump.body[0] - bump.stop : NaN;
  check('walking into someone stops at their body',
    bump.body && Math.abs(bump.body[0] - 2) < 0.1 && gap > 0.48 && gap < 0.6,
    `stopped at x ${bump.stop.toFixed(2)}, ${gap.toFixed(2)} m from them (they stood at x ${bump.body?.[0].toFixed(2)})`);
  check('a click walk past them goes round, and gets there',
    bump.last === 'arrived' && bump.plan >= 2 && bump.nearest >= 0.5 && Math.hypot(bump.end[0] - 4, bump.end[1]) < 0.5,
    `${bump.plan} legs, nearest ${bump.nearest.toFixed(2)} m, ${bump.last}`);

  // --- walls muffle ---------------------------------------------------------
  // the server sends a line to everyone within earshot; a wall between halves
  // how far it carries (normal: 10 m, 5 m through a wall)
  const wall = (on) => call((a) => {
    const T = window.__city.world.THREE, p = window.__player;
    if (a.on) {
      const w = new T.Mesh(new T.BoxGeometry(0.3, 5, 8), new T.MeshBasicMaterial());
      w.position.set(2, p.pos.y + 2.5, 0);
      w.updateMatrixWorld();
      w.name = 'check-wall';
      p.all.push(w);
    } else {
      const i = p.all.findIndex((o) => o.name === 'check-wall');
      if (i >= 0) p.all.splice(i, 1);
    }
  }, { on });
  const heardNow = () => call(() => window.__talk.heard.slice());
  await place(0, 0, Math.PI / 2);
  other.p = [4, Y, 0, -Math.PI / 2];
  await settle(600);
  await wall(true);
  await wait(2100);
  other.say('through the wall, close');
  await wait(500);
  await tick(1, false);
  other.p = [7, Y, 0, -Math.PI / 2];
  await settle(600);
  await wait(1600);
  other.say('through the wall, too far');
  await wait(500);
  await tick(1, false);
  await wall(false);
  await wait(1600);
  other.say('no wall now, same place');
  await wait(500);
  await tick(1, false);
  const muffled = await heardNow();
  check('through a wall a voice carries half as far, and is heard as through a wall',
    muffled.some((l) => /4 m ahead, through a wall: “through the wall, close”$/.test(l))
      && !muffled.some((l) => l.includes('too far'))
      && muffled.some((l) => /7 m ahead: “no wall now, same place”$/.test(l)),
    JSON.stringify(muffled.slice(-3)));

  // --- marks -----------------------------------------------------------------
  other.p = [5, Y, 0.6, -Math.PI / 2];
  await settle(800);
  await place(0, 0, Math.PI / 2);
  const showMarks = () => call(() => {
    window.__city.step(1, 1 / 60, false);
    window.__marks.update();
    return window.__marks.list;
  });
  await call(() => window.__marks.set(true));
  const seenMarks = await showMarks();
  const rosaMark = seenMarks.find((m) => m.kind === 'person');
  check('marks: the person in front of you has a number, saying only what can be seen of them',
    !!rosaMark && rosaMark.label === 'Rosa' && /^\d+: Rosa, [4-6] m ahead/.test(rosaMark.said),
    JSON.stringify(seenMarks));
  await wall(true);
  await call(() => new Promise((r) => setTimeout(r, 250)));
  const behindWall = await showMarks();
  await wall(false);
  await call(() => new Promise((r) => setTimeout(r, 250)));
  const again = await showMarks();
  check('marks: nobody behind a wall is marked, and when the wall goes they keep their number',
    !behindWall.some((m) => m.kind === 'person') && again.find((m) => m.kind === 'person')?.n === rosaMark?.n,
    `behind: ${JSON.stringify(behindWall)}; after: ${JSON.stringify(again)}`);
  const toRosa = await call(() => {
    const p = window.__player;
    document.querySelector('#marks .mark.person:not([hidden])')?.click();
    for (let i = 0; i < 40 && p.goal; i++) window.__city.step(10, 1 / 60, false);
    const them = p.people[0]?.position;
    const yawTo = them ? Math.atan2(them.x - p.pos.x, them.z - p.pos.z) : NaN;
    return { last: p.lastWalk, gap: them ? Math.hypot(them.x - p.pos.x, them.z - p.pos.z) : null, facing: Math.cos(p.yaw - yawTo) };
  });
  check('marks: clicking a person\'s walks you beside them, at talking distance, turned to them',
    toRosa.last === 'arrived' && toRosa.gap > 1.0 && toRosa.gap < 1.6 && toRosa.facing > 0.95,
    JSON.stringify(toRosa));
  const door = await call(async () => {
    const c = window.__city;
    const shop = c.lots.find((l) => c.door(l.slug) !== null);
    if (!shop) return { shop: null };
    c.teleport(shop.slug);
    const list = () => { c.step(1, 1 / 60, false); window.__marks.update(); return window.__marks.list; };
    await new Promise((r) => setTimeout(r, 250));
    const seen = list();
    const mark = seen.find((m) => m.kind === 'door');
    const el = [...document.querySelectorAll('#marks .mark.door:not([hidden])')].find((e) => e.textContent.endsWith(shop.name));
    const p = window.__player;
    // step back off the spot first, so the walk to the door is a walk
    p.pos.set(p.pos.x + Math.sin(p.yaw) * -3, p.pos.y, p.pos.z + Math.cos(p.yaw) * -3);
    el?.click();
    for (let i = 0; i < 40 && p.goal; i++) c.step(10, 1 / 60, false);
    c.step(60, 1 / 60, false);   // a door takes 0.7 s to slide open
    const lot = c.lotById(shop.lot);
    const face = lot ? Math.cos(p.yaw - (lot.yaw + Math.PI)) : NaN;
    return { shop: shop.name, mark, clicked: !!el, last: p.lastWalk, face, open: c.door(shop.slug) };
  });
  check('marks: a shop\'s door has a number and the name on its sign; clicking it walks you outside, turned to it, and it opens',
    door.mark?.label === door.shop && door.clicked && door.last === 'arrived' && door.face > 0.95 && door.open > 0.5,
    JSON.stringify(door));
  await call(() => window.__marks.set(false));

  other.leave();
  await settle(600);
  await place(0, 0, Math.PI / 2);
  const gone = await call(async () => {
    const p = window.__player;
    p.keys.add('KeyW');
    window.__city.step(120, 1 / 60, false);
    p.keys.delete('KeyW');
    return { people: p.people.length, x: p.pos.x };
  });
  check('someone who leaves is no longer in the way', gone.people === 0 && gone.x > 2.5, `${gone.people} bodies, walked to x ${gone.x.toFixed(2)}`);

  // --- everyone on the maps (Robin 2026-12-18) ------------------------------
  // One visitor 12 m away, inside the minimap's circle, and one about 80 m
  // away: beyond the people near the server sends (60 m), so only the
  // once-a-second everyone feed puts them on the full map.
  const nearBy = visitor([12, Y, 0, 0]);
  const farOff = visitor([80, Y, 20, 0]);
  await new Promise((r) => setTimeout(r, 2500));
  const dots = await call(async (ids) => {
    window.__city.step(1);
    const mm = window.__city.minimap.state().people;
    const colour = (id) => '#' + window.__presence.accentOf(id).toString(16).padStart(6, '0');
    const listed = window.__presence.people().map((p) => ({ id: p.id, ok: p.colour === colour(p.id) }));
    dispatchEvent(new KeyboardEvent('keydown', { key: 'm', bubbles: true }));
    const t0 = Date.now();
    while (!window.__overview && Date.now() - t0 < 3000) await new Promise((r) => setTimeout(r, 50));
    window.__overview?.draw();
    const ov = window.__overview?.people() || null;
    window.__overview?.close();
    await new Promise((r) => setTimeout(r, 300));
    const has = (list, id) => !!list?.some((d) => d.id === id);
    const me = window.__player.pos;
    return { minimap: { near: has(mm, ids.near), far: has(mm, ids.far), at: mm.find((d) => d.id === ids.near), want: Math.hypot(12 - me.x, me.z) * 2.4 },
      map: ov && { near: has(ov, ids.near), far: has(ov, ids.far), n: ov.length }, coloured: listed.every((l) => l.ok), listed: listed.length };
  }, { near: nearBy.id, far: farOff.id });
  check('everyone is on the maps: the minimap has a dot where someone near stands, in the colour they wear; the full map has them and someone 80 m off',
    dots.minimap.near && !dots.minimap.far && Math.abs(Math.hypot(dots.minimap.at?.x ?? 0, dots.minimap.at?.y ?? 0) - dots.minimap.want) < 3
      && dots.map?.near && dots.map?.far && dots.coloured,
    JSON.stringify(dots));
  nearBy.leave(); farOff.leave();

  // --- a shop's agent, opening the page ------------------------------------
  const s = signed('tidepool');
  await load(`&signed=${Buffer.from(s.payload).toString('base64url')}.${s.sig}`);
  const asShop = await call(async () => {
    const t0 = Date.now();
    while (!window.__presence.myTag && Date.now() - t0 < 10000) await new Promise((r) => setTimeout(r, 100));
    window.__city.step(1);
    return { tag: window.__presence.myTag, search: location.search, token: !!sessionStorage.getItem('otra_name_token'),
      button: document.querySelector('#talk .say .me').textContent };
  });
  check('a shop\'s agent opening the page with ?signed= wears the shop\'s name, and the signature leaves the address bar',
    asShop.tag?.site === 'tidepool' && asShop.button === 'Tidepool ✓' && !/signed=/.test(asShop.search) && asShop.token, JSON.stringify(asShop));
  await load();
  const reloaded = await call(async () => {
    const t0 = Date.now();
    while (!window.__presence.myTag && Date.now() - t0 < 10000) await new Promise((r) => setTimeout(r, 100));
    return window.__presence.myTag;
  });
  check('after a reload the shop\'s name goes back on, without signing again', reloaded?.site === 'tidepool', JSON.stringify(reloaded));
  // The map you arrive on, before you are anywhere in the city (a bare "/";
  // ?map= opens it under the harness): everyone is on it already.
  const v1 = visitor([12, Y, 0, 0]), v2 = visitor([-40, Y, 30, 0]);
  await new Promise((r) => setTimeout(r, 1500));
  await page.goto(`${origin}/?ws=ws://127.0.0.1:${PORT}&headless=1&map=1`);
  const arrival = await call(async (ids) => {
    const t0 = Date.now();
    const seen = () => (window.__overview?.people() || []).map((d) => d.id);
    while (!(ids.every((id) => seen().includes(id))) && Date.now() - t0 < 30000) await new Promise((r) => setTimeout(r, 200));
    return { mode: window.__overview?.mode || null, seen: seen(), me: window.__presence.me };
  }, [v1.id, v2.id]);
  check('the map you arrive on, before you are anywhere, shows everyone in the city as dots',
    arrival.mode === 'door' && [v1.id, v2.id].every((id) => arrival.seen.includes(id)) && !arrival.seen.includes(arrival.me), JSON.stringify(arrival));
  v1.leave(); v2.leave();
} catch (e) {
  check('the check ran', false, String(e.message || e).slice(0, 300));
} finally {
  try { await page?.close(); } catch { /* gone */ }
  try { server?.close(); } catch { /* gone */ }
  sitesSrv.close();
  srv.kill();
}

const failed = checks.filter((c) => !c.ok).length;
console.log(`\n${failed ? 'FAIL' : 'PASS'}  ${checks.length - failed}/${checks.length} checks`);
process.exit(failed ? 1 : 0);
