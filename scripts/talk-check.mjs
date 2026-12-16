// The talk check: talking and solid people in the page, end to end.
//
// scripts/presence-check.mjs holds the server to earshot, limits and the log
// with bare sockets. This holds the page to what a visitor (or an agent
// reading screenshots) actually gets: the real presence server, the real
// page in headless Chrome, and a second visitor played by a socket here.
//
//   * the say box is up once the city is connected, and says how far you will
//     be heard and that what you say is kept;
//   * a line said 4 m ahead is in "heard" with who, where and the words, and
//     in a bubble over the speaker's head, on screen;
//   * a line typed in the say box reaches someone in earshot, is logged, and
//     the letters typed never walk you or open the map;
//   * a normal voice 18 m away is not heard, a loud one is;
//   * other people are solid: walking into one stops at their body, a click
//     walk goes round them, and someone who leaves is no longer in the way.
//
//   node scripts/talk-check.mjs [--port 8798]
import { spawn } from 'node:child_process';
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
const srv = spawn(process.execPath, [join(HERE, 'server', 'presence.mjs')], {
  env: { ...process.env, PORT: String(PORT), TALK_LOG_DIR: '' }, stdio: ['ignore', 'pipe', 'pipe'] });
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

  await page.goto(`${origin}/?ws=ws://127.0.0.1:${PORT}&headless=1`);
  await evx(`(async () => {
    const t0 = Date.now();
    while (!document.getElementById('stats')?.dataset.load && Date.now() - t0 < 90000) await new Promise((r) => setTimeout(r, 150));
  })()`, 120000);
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
      shown: getComputedStyle(box).display !== 'none', note: box.querySelector('.note')?.textContent || '' };
  });
  check('the say box is up once the city is connected, and says how far you will be heard and that it is kept',
    stand.connected && stand.shown && /10 m/.test(stand.note) && /log/.test(stand.note), stand.note);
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
  await tick();
  await place(0, 0, Math.PI / 2);
  other.say('hello from the boulevard');
  await wait(400);
  await tick();
  const heard = await call(() => {
    const b = document.querySelector('#bubbles .bubble');
    const r = b?.getBoundingClientRect();
    const c = window.__city.camera.position;
    {
      const P = window.__player, T = window.__city.world.THREE;
      const hits = [];
      const right = new T.Vector3().crossVectors(P.camDir, new T.Vector3(0, 1, 0)).normalize();
      const up = new T.Vector3().crossVectors(right, P.camDir).normalize();
      for (const [ox, oy] of [[0, 0], [1, 0], [-1, 0], [0, 1], [0, -1]]) {
        const dir = P.camDir.clone().multiplyScalar(4.6).addScaledVector(right, ox * 0.3).addScaledVector(up, oy * 0.3);
        const reach = dir.length(); dir.divideScalar(reach);
        const rc = new T.Raycaster(P.controls.target.clone(), dir, 0, reach);
        const h = rc.intersectObjects(P.all, false)[0];
        if (h) hits.push(h);
      }
      window.__probe = { clear: P.probeCamera(4.6), want: P.camWant, fp: P.firstPerson, target: P.controls.target.toArray().map((v) => +v.toFixed(2)), dir: P.camDir.toArray().map((v) => +v.toFixed(2)) };
      const path = (o) => { const n = []; while (o && n.length < 5) { n.push(o.name || o.type); o = o.parent; } return n.join(' < '); };
      window.__hitdbg = hits.map((h) => ({ d: +h.distance.toFixed(2), at: [h.point.x, h.point.y, h.point.z].map((v) => +v.toFixed(2)), what: path(h.object), want: P.camWant }));
    }
    return { lines: window.__talk.heard, bubble: b?.textContent || null, cam: [c.x, c.y, c.z].map((v) => +v.toFixed(2)),
      shown: !!b && getComputedStyle(b).display !== 'none',
      cx: r ? (r.left + r.right) / 2 / innerWidth : null, top: r ? r.top : null, bottom: r ? r.bottom / innerHeight : null };
  });
  const said = heard.lines.at(-1) || '';
  check('a line said 4 m ahead is in "heard": who, where, the words',
    /^a visitor in [a-z ]+, 4 m ahead: “hello from the boulevard”$/.test(said), said);
  check('and in a bubble over the speaker\'s head, on screen',
    heard.bubble === 'hello from the boulevard' && heard.shown && Math.abs(heard.cx - 0.5) < 0.2 && heard.top >= 0 && heard.bottom < 0.7,
    heard.bubble ? `centre ${heard.cx?.toFixed(2)}, bottom ${heard.bottom?.toFixed(2)}, camera at ${heard.cam} ${JSON.stringify(await call(() => [window.__hitdbg, window.__probe]))}` : 'no bubble');

  // --- saying --------------------------------------------------------------
  const typed = await call(async () => {
    const at = [window.__player.pos.x, window.__player.pos.z];
    dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', code: 'Enter', bubbles: true }));
    const input = document.querySelector('#talk input');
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

  // --- solid people --------------------------------------------------------
  other.p = [2, Y, 0, -Math.PI / 2];
  await settle();
  await place(0, 0, Math.PI / 2);
  const bump = await call(() => {
    const p = window.__player;
    window.__city.step(2, 1 / 60, false);
    const body = p.people[0]?.position;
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
    return { body: body && [body.x, body.z], stop, plan, nearest, end: [p.pos.x, p.pos.z], last: p.lastWalk };
  });
  // their body is 0.5 m across and the visitor's 0.56 m: 0.53 m centre to centre
  const gap = bump.body ? bump.body[0] - bump.stop : NaN;
  check('walking into someone stops at their body',
    bump.body && Math.abs(bump.body[0] - 2) < 0.05 && gap > 0.48 && gap < 0.6,
    `stopped at x ${bump.stop.toFixed(2)}, ${gap.toFixed(2)} m from them`);
  check('a click walk past them goes round, and gets there',
    bump.last === 'arrived' && bump.plan >= 2 && bump.nearest >= 0.5 && Math.hypot(bump.end[0] - 4, bump.end[1]) < 0.5,
    `${bump.plan} legs, nearest ${bump.nearest.toFixed(2)} m, ${bump.last}`);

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
} catch (e) {
  check('the check ran', false, String(e.message || e).slice(0, 300));
} finally {
  try { await page?.close(); } catch { /* gone */ }
  try { server?.close(); } catch { /* gone */ }
  srv.kill();
}

const failed = checks.filter((c) => !c.ok).length;
console.log(`\n${failed ? 'FAIL' : 'PASS'}  ${checks.length - failed}/${checks.length} checks`);
process.exit(failed ? 1 : 0);
