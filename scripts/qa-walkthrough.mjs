#!/usr/bin/env node
// Walks the REAL city client in headless Chrome and fails loudly when it
// stops behaving. Not preview.html: this is public/index.html, the page a
// visitor gets, driven through window.__city (see the comment beside it).
//
// Why this exists: `validate plots` is path-filtered to public/plots/**, so
// until this did, a change to the client, to lib/ or to scripts/ reached main
// with nothing but the docs check green. window.__step had been sitting in
// the page since launch with nothing driving it.
//
// Two rules the checks live by:
//   * every expectation comes from the city's own data — /plots/index.json,
//     /city/map.json, /city/lots.json — never from a constant here. The city
//     gains lots and roads without anyone editing this file.
//   * assertions are numeric or structural, never pixels. Software WebGL,
//     bloom and a running clock make image diffing permanently flaky;
//     screenshots here are evidence for a human, not a test.
//
// What the map added (docs/map/PROJECT.md §5): every road is walked end to
// end by a real PlayerController, not just the boulevard; every lot on the
// plat — claimed or vacant — is stood in front of and stepped onto; a vacant
// board offers its own claim url; /lot/<id> lands outside that lot; and the
// plan page (/map) renders as the fixture it is.
//
// Usage: node scripts/qa-walkthrough.mjs [--out=qa-out] [--keep]
import { mkdirSync, writeFileSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { serve } from '../lib/static-server.mjs';
import { launchChrome } from '../lib/headless-chrome.mjs';
import { BUDGETS, limit, streetCallLimit } from '../lib/qa-budgets.mjs';
import { roadSegments, standingPoint, lotToWorld, BOARD_LOCAL, BLADE, namePlates, roundaboutArms, squares } from '../public/js/city-map.mjs';

const argv = process.argv.slice(2);
const arg = (k, d) => (argv.find((a) => a.startsWith(`--${k}=`)) || `--${k}=${d}`).slice(k.length + 3);
const OUT = arg('out', 'qa-out');
const ROOT = join(new URL('..', import.meta.url).pathname, 'public');
// Two knobs, both so a measurement means one thing.
//   * presence points at a dead port: a peer wandering into shot changes the
//     draw-call count.
//   * ?headless=1 pins the graphics preset to high and freezes the frame-rate
//     guard. Without it the guard reads a software renderer's fps, steps the
//     preset down mid-run, and the budget becomes a fact about the machine
//     rather than about the city.
const SOLO = 'ws=ws://127.0.0.1:1&headless=1';

rmSync(OUT, { recursive: true, force: true });
mkdirSync(OUT, { recursive: true });

const results = [];
const consoleErrors = [];
let shots = 0;

const { server, origin } = await serve(ROOT);
const page = await launchChrome({
  width: 1280,
  height: 720,
  // Nothing off this machine. Google Analytics is loaded unconditionally by
  // index.html and armLink() fires plot_board_click, so an unguarded run would
  // post fake sessions to the live property; plot live-feed panels would poll
  // third-party sites on every build too. Blocking at the resolver means the
  // page under test is the page that ships, not a doctored copy.
  args: ['--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE 127.0.0.1, EXCLUDE localhost'],
});
page.onConsole((type, text) => {
  if (type === 'error') consoleErrors.push(text.slice(0, 200));
});

const evx = (expr, ms = 60000) => page.evaluate(expr, { timeoutMs: ms });
// The budget `call` gives each evaluate. A check that makes many short calls
// and grows with the city may raise it for its own duration (see the lot
// sweep below); it never changes what a check measures.
let callBudget = 60000;
const call = (fn, a) => evx(`(${String(fn)})(${JSON.stringify(a === undefined ? null : a)})`, callBudget);

async function shot(label) {
  shots += 1;
  const file = join(OUT, `${String(shots).padStart(2, '0')}-${label.replace(/\W+/g, '-').toLowerCase().slice(0, 48)}.png`);
  try {
    writeFileSync(file, await page.screenshot({ timeoutMs: 120000 }));
    return file;
  } catch (e) {
    // Evidence, not a test: a busy machine that cannot composite a frame in
    // two minutes must not turn a passing walk into a red build.
    console.log(`  (screenshot failed: ${String(e.message || e).slice(0, 80)})`);
    return null;
  }
}

async function check(label, fn, { picture = false } = {}) {
  let ok = false;
  let info = {};
  try {
    const r = await fn();
    ok = r && typeof r === 'object' ? r.ok === true : r === true;
    if (r && typeof r === 'object') info = r;
  } catch (e) {
    info = { error: String(e.message || e).slice(0, 300) };
  }
  const picture_ = picture || !ok ? await shot(label) : null;
  results.push({ label, ok, ...info, ...(picture_ ? { shot: picture_ } : {}) });
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${label}${ok ? '' : `  ${JSON.stringify(info).slice(0, 240)}`}`);
  return info;
}

// --------------------------------------------------------------- page helpers
const open = async (query = '', path = '/') => {
  await page.goto(`${origin}${path}?${SOLO}${query ? `&${query}` : ''}`);
  const load = await evx(`(async () => {
    const t0 = Date.now();
    while (!document.getElementById('stats')?.dataset.load && Date.now() - t0 < 90000) {
      await new Promise((r) => setTimeout(r, 150));
    }
    return document.getElementById('stats').dataset.load || null;
  })()`, 120000);
  // A dispatched PointerEvent carries no real pointer, so OrbitControls'
  // setPointerCapture throws on every synthetic click. Stub it, or the console
  // fills with NotFoundError and buries the errors worth reading.
  await call(() => {
    const el = window.__city.renderer.domElement;
    el.setPointerCapture = () => {};
    el.releasePointerCapture = () => {};
    // Damping makes the camera's resting place depend on where it came from,
    // and the frustum decides what is culled — which is a draw-call count that
    // drifts with test order. The poster renderer turns it off for the same
    // reason: a measurement must not depend on the journey to it.
    window.__city.controls.enableDamping = false;
    // Venues stay impostors for the whole walk. This is the city's check, not
    // the stadium's (that is `npm run venue:check`): a lot on the ring stands
    // inside the stadium's load radius, and on a software renderer mounting
    // it — 1.3 MB, six new lights, every material recompiled — inside a
    // 60 s evaluate is how the 34-lot check died on a runner with "Internal
    // error" while passing on a laptop.
    for (const v of window.__city.venues.state()) window.__city.venues.forceTier(v.id, 0);
  });
  return load;
};

// Drawing, for the long sweeps. On the runners' software renderer a drawn
// frame costs most of a second, and the sweeps stood at the top of the walk's
// bill by drawing it: three or four frames a lot, one per half-second walked
// down every road, and the page's own render loop drawing another between any
// two calls (see `loop` below). Where a sweep reads only where the visitor got
// to, it says so: a teleport with draw = false, and a walk that draws only its
// last stretch ('last', so the picture shows where it arrived) or nothing
// ('none'). Everything else draws as it always did. The light pool's warm pass
// depends on that, because it compiles every material by drawing it.
const teleport = (x, z, yaw, dist = 5, height = 2.2, draw = true) => call((a) => {
  const p = window.__player, c = window.__city;
  p.pos.set(a.x, p.pos.y, a.z);
  p.vel.set(0, 0, 0);
  p.setStick(0, 0);
  if (a.yaw !== null) { p.yaw = a.yaw; p.avatar.group.rotation.y = a.yaw; }
  const ty = p.pos.y + 1.15;
  p.followPos.set(p.pos.x, ty, p.pos.z);
  c.controls.target.set(p.pos.x, ty, p.pos.z);
  c.camera.position.set(p.pos.x - Math.sin(p.yaw) * a.dist, ty + a.height, p.pos.z - Math.cos(p.yaw) * a.dist);
  c.controls.update();
  c.step(2, 1 / 60, a.draw);
  return { x: +p.pos.x.toFixed(2), z: +p.pos.z.toFixed(2) };
}, { x, z, yaw, dist, height, draw });

const walk = (seconds, sx = 0, sy = 1, draw = 'every') => call((a) => {
  const p = window.__player;
  const before = { x: p.pos.x, z: p.pos.z };
  let minY = p.pos.y, bad = 0;
  p.setStick(a.sx, a.sy);
  const frames = Math.round(a.seconds * 60);
  for (let i = 0; i < frames; i += 30) {
    const last = i + 30 >= frames;
    window.__city.step(Math.min(30, frames - i), 1 / 60, a.draw === 'every' || (a.draw === 'last' && last));
    minY = Math.min(minY, p.pos.y);
    if (!Number.isFinite(p.pos.x) || !Number.isFinite(p.pos.y) || !Number.isFinite(p.pos.z)) bad += 1;
  }
  p.setStick(0, 0);
  return {
    from: [+before.x.toFixed(2), +before.z.toFixed(2)],
    to: [+p.pos.x.toFixed(2), +p.pos.z.toFixed(2)],
    moved: +Math.hypot(p.pos.x - before.x, p.pos.z - before.z).toFixed(2),
    minY: +minY.toFixed(2),
    nonFinite: bad,
  };
}, { seconds, sx, sy, draw });

// The page's own render loop is a second clock and, here, a second renderer:
// between any two of this file's calls it draws a whole frame nobody reads,
// and a sweep is hundreds of calls. The sweeps stop it and step the world
// themselves, as measure() does, and start it again after, for the checks
// that read the page as it runs.
const loop = (on) => call((a) => { if (a) window.__city.resume(); else window.__city.pause(); }, on);

const measure = () => call(() => {
  const c = window.__city;
  c.pause();                      // the animation loop is a second clock
  c.renderer.info.reset();        // autoReset is off, so counts accumulate
  c.step(1, 1 / 60);
  const i = c.renderer.info.render;
  let lights = 0;
  const kinds = {};
  c.scene.traverse((o) => {
    if (!o.isLight || !o.visible) return;
    lights += 1;
    kinds[o.type] = (kinds[o.type] || 0) + 1;
  });
  return { calls: i.calls, tris: i.triangles, lights, kinds, peers: window.__presence.count };
});

// the avatar faces (sin yaw, cos yaw); a lot's front is its local +z
const faceYaw = (ux, uz) => Math.atan2(ux, uz);
const near = (a, b, tol) => Math.hypot(a[0] - b[0], a[1] - b[1]) <= tol;

// ------------------------------------------------------------------- the walk
const load = await open();
const [man, map, plat] = await Promise.all(['/plots/index.json', '/city/map.json', '/city/lots.json']
  .map((u) => evx(`(async () => (await (await fetch("${u}")).json()))()`)));
const lots = man.lots;
const vacant = man.vacant || [];
const shops = lots.filter((l) => l.type === 'shop');
const everyLot = Object.values(plat.lots);
const roads = map.roads.filter((r) => r.name);
console.log(`\ncity: ${lots.length} lots (${shops.length} shops), ${vacant.length} vacant of ${everyLot.length}, ${roads.length} named roads\n`);

await check(`every plot loads (${lots.length} in the manifest)`, () =>
  ({ ok: new RegExp(`^${lots.length}/${lots.length} plots`).test(load || ''), load }), { picture: true });

await check('graphics pinned, guard frozen — so the numbers mean something', async () => {
  const p = await call(() => window.__city.stats());
  const g = await call(() => ({ quality: window.__city.perf.quality, pinned: window.__city.perf.pinned, enabled: window.__city.perf.enabled }));
  return { ok: p.quality === 'high' && g.enabled === false, quality: p.quality, guardEnabled: g.enabled, pixelRatio: p.pixelRatio };
});

// index.html carries a plain document (#plain) for whatever runs no script: a
// crawler, an answer engine, a text browser. With scripts on it must not be
// there at all — not drawn, not under a click, not a scrollbar. The other
// half, the page with scripts off, is checked at the end of the walk.
await check('with JavaScript, the no-script page is out of the way', async () => {
  const r = await call(() => {
    const el = document.getElementById('plain');
    return { js: document.documentElement.classList.contains('js'), present: !!el,
      display: el ? getComputedStyle(el).display : null,
      scrolls: document.documentElement.scrollHeight > innerHeight + 1 };
  });
  return { ok: r.js && r.present && r.display === 'none' && !r.scrolls, ...r };
});

await check('analytics never reached the network', async () =>
  ({ ok: (await evx('typeof window.google_tag_manager')) === 'undefined', gtm: await evx('typeof window.google_tag_manager') }));

await check('spawn is where the map says, on the ground', async () => {
  const s = await call(() => ({ pos: window.__player.pos.toArray().map((v) => +v.toFixed(2)) }));
  return { ok: near([s.pos[0], s.pos[2]], [map.spawn.x, map.spawn.z], 1) && Math.abs(s.pos[1]) < 0.5, ...s, spawn: map.spawn };
});

await check(`a board that answers for every plot (${lots.length}) and every vacant lot (${vacant.length})`, async () => {
  const r = await call((a) => {
    const c = window.__city;
    // Every board is a quad in an atlas mesh (js/street.js): the k-th lot of
    // each kind is quad k % 64 of mesh k / 64 of that kind, two triangles each.
    const per = 64;
    const atlas = (prefix) => c.street.interactables.filter((o) => o.userData.linkAt && o.name.startsWith(prefix));
    const answers = (meshes, list, url) => list.filter((l, i) => meshes[Math.floor(i / per)]?.userData.linkAt(2 * (i % per))?.url === url(l)).length;
    const plotMeshes = atlas('plot_boards:');
    const vacantMeshes = atlas('vacant_boards:');
    return {
      claimed: answers(plotMeshes, a.lots, (l) => l.url), vacantAnswered: answers(vacantMeshes, a.vacant, (v) => v.claim),
      meshes: { plots: plotMeshes.length, vacant: vacantMeshes.length },
    };
  }, { lots: lots.map((l) => ({ url: l.url })), vacant: vacant.map((v) => ({ claim: v.claim })) });
  return { ok: r.claimed === lots.length && r.vacantAnswered === vacant.length, ...r, expected: { claimed: lots.length, vacant: vacant.length } };
});

await check(`a door controller for every shop (${shops.length})`, async () => {
  const n = await call(() => window.__city.doors.count);
  return { ok: n >= shops.length, doors: n, shops: shops.length };
});

await check(`a street name plate at each end of every named road (${namePlates(map).length}), one per short stub`, async () => {
  const r = await call(() => ({ plates: window.__city.roads.plates, meshes: window.__city.roads.group.children.filter((o) => o.name.startsWith('plates:')).length }));
  return { ok: r.plates === namePlates(map).length && r.meshes === roads.length, ...r, roads: roads.length };
});

// --- every road, end to end, on foot ----------------------------------------
// A real PlayerController at a full stick, along each segment's axis from one
// trimmed end to the other. This is what catches an invisible wall (a fence
// seam) and anything standing on the road, which a flood fill of the fence
// alone cannot see.
await loop(false);   // through the shimmer sweep
for (const road of map.roads) {
  const segs = roadSegments(map, road.id);
  await check(`${road.name || road.id} is walkable end to end (${segs.length} segment${segs.length === 1 ? '' : 's'})`, async () => {
    const legs = [];
    let ok = true;
    for (const s of segs) {
      // A leg stops short of a roundabout or a dead end's kerb, but runs ON
      // through a joint into the next segment: stopping short of every joint
      // is how a kerb across the boulevard at a joint passed this walk from
      // 2026-10-16 to 2026-12-02.
      const stop = s.endB === 'joint' ? s.L + 3 : s.L - s.trimB - 1.5;
      const a = [s.a[0] + s.ux * (s.trimA + 1), s.a[1] + s.uz * (s.trimA + 1)];
      const b = [s.a[0] + s.ux * stop, s.a[1] + s.uz * stop];
      const L = Math.hypot(b[0] - a[0], b[1] - a[1]);
      await teleport(a[0], a[1], faceYaw(s.ux, s.uz), 5, 2.2, false);
      const r = await walk(L / 5.6 + 1.5, 0, 1, 'last');   // run speed, plus a margin to arrive
      // Progress ALONG the road: the avatar keeps running past the end into
      // the roundabout (or up to the dead end's kerb), so "near the end point"
      // would fail on a road that is perfectly walkable.
      const progress = (r.to[0] - a[0]) * s.ux + (r.to[1] - a[1]) * s.uz;
      const arrived = progress >= L - 0.5 && r.nonFinite === 0 && r.minY > -0.2;
      ok &&= arrived;
      legs.push({ segment: s.id, metres: +L.toFixed(1), progressed: +progress.toFixed(1), arrived, to: r.to });
    }
    return { ok, legs };
  }, { picture: road.lots != null });
}

await check('the stick dead zone holds, and full deflection walks', async () => {
  await teleport(0, 0, Math.PI / 2);
  const still = await walk(2, 0.05, 0);
  await teleport(0, 0, Math.PI / 2);
  const moved = await walk(2, 0, 1);
  return { ok: still.moved < 0.05 && moved.moved > 2, deadZone: still.moved, full: moved.moved };
});

// Click (or tap) the ground to walk there (docs/agent-presence/design.md).
// From a lot's standing point, the spot is 2.5 m onto the lot: the frontage
// the sweep below proves walkable. A still click walks to it and stops on it;
// a drag is the camera's; a spot past the reach is refused; keys take over.
await check('a click on the ground walks there, a drag does not, a far spot is refused', async () => {
  const lot = lots[Math.floor(lots.length / 2)];
  return call((a) => {
    const c = window.__city, p = window.__player, cv = c.renderer.domElement;
    const press = (x, y, x2 = x, y2 = y) => {
      cv.dispatchEvent(new PointerEvent('pointerdown', { clientX: x, clientY: y, bubbles: true, button: 0, pointerId: 9 }));
      cv.dispatchEvent(new PointerEvent('pointerup', { clientX: x2, clientY: y2, bubbles: true, button: 0, pointerId: 9 }));
    };
    // a tick at a time until the walk ends, undrawn: where it ended is what is read
    const until = (max) => { let f = 0; while (p.goal && f < max) { c.step(1, 1 / 60, false); f++; } return +(f / 60).toFixed(2); };
    c.teleport(a.slug);
    c.step(30, 1 / 60);
    const from = p.pos.clone();
    const tx = from.x + Math.sin(p.yaw) * 2.5, tz = from.z + Math.cos(p.yaw) * 2.5;
    const v = new c.camera.position.constructor(tx, from.y, tz).project(c.camera);
    const sx = ((v.x + 1) / 2) * innerWidth, sy = ((1 - v.y) / 2) * innerHeight;
    // a drag of 40 px from the same spot: the camera's, not a walk
    press(sx, sy, sx + 40, sy);
    const dragged = !!p.goal;
    press(sx, sy);
    const started = !!p.goal;
    const secs = until(600);
    const off = Math.hypot(p.pos.x - tx, p.pos.z - tz);
    const arrived = p.lastWalk;
    const far = p.walkTo(p.pos.x + p.reach + 5, p.pos.z);
    const farSaid = p.lastWalk;
    p.walkTo(from.x, from.z);
    c.step(10, 1 / 60);
    p.keys.add('KeyS');
    c.step(2, 1 / 60);
    p.keys.clear();
    const keysSaid = p.lastWalk;
    return {
      ok: !dragged && started && arrived === 'arrived' && off < 0.5 && secs < 3
        && far === false && farSaid === 'too far' && keysSaid === 'cancelled' && !p.goal,
      lot: a.slug, dragged, started, arrived, off: +off.toFixed(2), secs, far, farSaid, keysSaid,
    };
  }, { slug: lot.slug });
});

// A click walk goes round what is in its way (js/clearpath.mjs). Every lot's
// info-board post stands in the strip along its frontage, narrower than a
// body from the shopfront, and walk test 3 (docs/agent-presence/walk-test-3.md)
// lost a dozen moves wedged behind one: the body walked half into thin posts
// and gave up on straight lines. So: along each frontage, 0.75 m out from the
// lot line, from one side of the lot to the other and back. Every walk must
// arrive, must have planned a way round (the straight line is shut), and the
// body must never come nearer the post than its own half-width and the
// post's allow. The board and pole stand at the same place in every lot, so
// one lot for each way a frontage faces covers them all.
await check('a click walk goes round the info-board post in its way, never into it', async () => {
  const r = await call(() => {
    const c = window.__city, p = window.__player, W = c.world;
    const byYaw = new Map();
    for (const l of c.lots) {
      const lot = W.lotById(l.lot);
      if (!lot) continue;
      const k = Math.round(lot.yaw / (Math.PI / 2)) & 3;
      const s = W.standingPoint(lot);
      const d = Math.hypot(s.x - c.spawn.x, s.z - c.spawn.z);
      if (!byYaw.has(k) || d < byYaw.get(k).d) byYaw.set(k, { lot, d });
    }
    const walks = [];
    for (const { lot } of byYaw.values()) {
      const post = W.lotToWorld(lot, 3.4, 5.45);   // BOARD_LOCAL (js/city-map.mjs)
      for (const [a, b] of [[-3.8, 3.8], [3.8, -3.8]]) {
        const s = W.lotToWorld(lot, a, 5.75), t = W.lotToWorld(lot, b, 5.75);
        c.teleport({ x: s.x, z: s.z, yaw: lot.yaw });
        c.step(2, 0.05, false);
        p.walkTo(t.x, t.z);
        const legs = p.goal?.path?.length || 1;
        let f = 0, nearest = Infinity;
        while (p.goal && f < 300) {
          c.step(1, 0.05, false);
          f++;
          nearest = Math.min(nearest, Math.hypot(p.pos.x - post.x, p.pos.z - post.z));
        }
        walks.push({ lot: lot.id, said: p.lastWalk, legs, off: +Math.hypot(p.pos.x - t.x, p.pos.z - t.z).toFixed(2),
          nearest: +nearest.toFixed(2), secs: +(f * 0.05).toFixed(2) });
      }
    }
    return { walks, radius: p.radius };
  });
  // the post is 0.16 m square: a body centre nearer than its own half-width
  // plus the post's (less 3 cm of slack) has walked into it
  const clear = r.radius + 0.08 - 0.03;
  const bad = r.walks.filter((w) => w.said !== 'arrived' || w.off > 0.5 || w.legs < 2 || w.nearest < clear);
  return { ok: r.walks.length >= 8 && bad.length === 0, walks: r.walks.length, clear: +clear.toFixed(2), bad, sample: r.walks.slice(0, 2) };
});

// A walk that did not get there leaves a pink ring where you pointed until
// you move again: a slow agent looks ten seconds after it clicked, and a ring
// that had faded by then said nothing (walk test 3). Down the middle of the
// boulevard, a click 30 m ahead is past the reach.
await check('a click past the reach leaves its pink ring until you move', async () => {
  const r = await call(() => {
    const c = window.__city, p = window.__player, ring = c.walkRing;
    c.teleport({ x: 0, z: 0, yaw: Math.PI / 2 });
    c.step(30, 1 / 60);
    const V = c.camera.position.constructor;
    const v = new V(p.pos.x + 30 * Math.sin(p.yaw), p.pos.y, p.pos.z + 30 * Math.cos(p.yaw)).project(c.camera);
    const walked = c.walkToScreen(((v.x + 1) / 2) * innerWidth, ((1 - v.y) / 2) * innerHeight);
    const said = p.lastWalk;
    c.step(600, 1 / 60, false);   // ten seconds standing still
    const held = { visible: ring.visible, opacity: +ring.material.opacity.toFixed(2), pink: ring.material.color.getHex() === 0xff2e88 };
    p.keys.add('KeyW');
    c.step(30, 1 / 60, false);    // half a second's walk
    p.keys.clear();
    c.step(60, 1 / 60, false);
    return { walked, said, held, afterMoving: ring.visible };
  });
  return { ok: r.walked === false && r.said === 'too far' && r.held.visible && r.held.opacity > 0.8 && r.held.pink && !r.afterMoving, ...r };
});

// --- every lot on the plat, claimed or vacant ------------------------------
// Stand where /lot/<id> puts a visitor and step onto the lot: the standing
// point is clear, the frontage is walkable, and nothing is clamped away.
//
// Its OWN evaluate budget, like the shimmer sweep below. This is ~130 short
// calls and it grows with the map: at 65 lots it runs about three minutes on
// a runner, and in October it went red three runs in five with ONE call —
// a 72-frame walk that normally takes ~1.5 s — not answering in 60 s, while
// the same tree passed on the next run and on a laptop. That is a renderer
// stall somewhere in a long sweep, not a lot you cannot walk onto; so each
// call gets 180 s, and the slowest calls are reported so a stall names where
// it happened.
await check(`every lot's standing point is clear and its frontage is walkable (${everyLot.length} lots)`, async () => {
  const bad = [];
  const slow = [];
  callBudget = 180000;
  try {
    for (const l of everyLot) {
      const t0 = Date.now();
      const sp = standingPoint(l);
      const at = await teleport(sp.x, sp.z, sp.yaw, 5, 2.2, false);
      const r = await walk(1.2, 0, 1, 'none');
      const ms = Date.now() - t0;
      if (ms > 10000) slow.push({ lot: l.id, ms });
      const toward = lotToWorld(l, 0, 3);            // 3 m in front of the centre: the frontage
      const progressed = Math.hypot(r.to[0] - at.x, r.to[1] - at.z) > 1.0;
      const closer = Math.hypot(r.to[0] - toward.x, r.to[1] - toward.z) < Math.hypot(at.x - toward.x, at.z - toward.z);
      if (!(progressed && closer && r.nonFinite === 0 && r.minY > -0.2)) bad.push({ lot: l.id, from: [at.x, at.z], to: r.to, moved: r.moved });
    }
  } finally {
    callBudget = 60000;
  }
  return { ok: bad.length === 0, blocked: bad.slice(0, 6), blockedCount: bad.length, ...(slow.length ? { slow: slow.sort((a, b) => b.ms - a.ms).slice(0, 4) } : {}) };
});

// --- nothing shimmers --------------------------------------------------------
// Two front faces at one depth have no winner, and the surface crawls as you
// walk past it. It arrives from geometry (a box laid on a box) and from the
// EXPORTER (Draco quantizes over a mesh's bounding box, so a small authored
// offset in a large mesh rounds to nothing), and both look identical on
// screen — so this measures the screen. The city is walked from where a
// visitor actually stands: the spawn, and the standing point outside every
// claimed lot, which is every build an agent has shipped.
//
// A WARNING budget, not a taste gate: a plot may look like anything, it may
// not fizz, and the builder cannot see their own work. See js/depth-probe.mjs
// for the measure and what the city read the day it landed.
await check(`nothing shimmers: no two surfaces share a depth (spawn + ${lots.length} lots)`, async () => {
  const seen = [];
  const bad = [];
  // Its OWN evaluate budget, and only four settle frames. Thousands of rays
  // is CPU work that has nothing to do with how fast the runner's renderer is,
  // and `call` gives Chrome a 60 s `Runtime.evaluate` timeout — which Chrome
  // enforces by TERMINATING the script and reporting `Internal error
  // (-32603)`, an error that says nothing about what it was doing. That is how
  // this check went red on main while every check after it passed. The venue
  // sweep was given the same headroom when it landed; this one was not.
  //
  // Twenty settle frames were twenty renders on a software renderer for
  // nothing: the camera does not move after a teleport and no animation moves
  // a surface in depth.
  const at = async (label, x, z, yaw) => {
    await teleport(x, z, yaw, 5, 2.2, false);
    const r = await evx(`(() => {
      window.__city.step(4, 1 / 60);
      // A coarser stride than the venue check's: that one sweeps thirteen
      // fixed cameras and does not grow, this one probes every claimed lot
      // and grows with the city. A defect worth catching covers percent of a
      // frame — the stadium's were 2%, and 16 still lands eighty samples on
      // one of those.
      return window.__city.coplanar({ step: 16 });
    })()`, 240000);
    seen.push({ where: label, percent: r.percent });
    if (!r.ok) bad.push({ where: label, percent: r.percent, budget: r.budget, worst: r.worst.slice(0, 2) });
  };
  await at('spawn', map.spawn.x, map.spawn.z, map.spawn.yaw);
  for (const l of lots) {
    const sp = standingPoint(l);
    await at(l.slug, sp.x, sp.z, sp.yaw);
  }
  seen.sort((a, b) => b.percent - a.percent);
  return { ok: bad.length === 0, worstThree: seen.slice(0, 3), over: bad };
});
await loop(true);

const door = shops[0];
const inFront = (l, d, dist = 5, height = 2.2) => { const p = lotToWorld(l, 0, d); return teleport(p.x, p.z, l.yaw + Math.PI, dist, height); };
await check(`doors open on approach (${door.slug})`, async () => {
  await inFront(door, 6.5);
  const open = await call(() => { window.__city.step(90, 1 / 60); return Math.max(...window.__city.doors.state().map((d) => d.open)); });
  return { ok: open > 0.95, open01: +open.toFixed(2) };
}, { picture: true });

await check('and close again behind you', async () => {
  await inFront(door, 9.5);   // 4.9 m from the door: past its 3.1 m close radius, still on the pavement
  const shut = await call(() => { window.__city.step(120, 1 / 60); return Math.max(...window.__city.doors.state().map((d) => d.open)); });
  return { ok: shut < 0.05, open01: +shut.toFixed(2) };
});

// --- boards: a plot's, then a vacant lot's -----------------------------------
// A board is one quad of an atlas mesh, so there is no object of its own to
// find: aim where the map puts it — the board frame's origin, 1.34 m up,
// which is where js/street.js draws the face.
const aim = (lot) => call((a) => {
  const c = window.__city;
  const v = new c.camera.position.constructor(a.at.x, 1.34, a.at.z);
  v.project(c.camera);
  return [((v.x + 1) / 2) * window.innerWidth, ((1 - v.y) / 2) * window.innerHeight];
}, { at: lotToWorld(lot, BOARD_LOCAL[0], BOARD_LOCAL[1]) });
const fire = (xy) => call((a) => {
  window.__city.renderer.domElement.dispatchEvent(new PointerEvent('pointerdown', { clientX: a[0], clientY: a[1], bubbles: true }));
  return window.__armed();
}, xy);

const board = lots[Math.floor(lots.length / 2)];
const boardStand = (l) => { const p = lotToWorld(l, BOARD_LOCAL[0], BOARD_LOCAL[1] + 3); return teleport(p.x, p.z, l.yaw + Math.PI, 4, 1.6); };
await check(`clicking a board offers the link without leaving (${board.slug})`, async () => {
  await boardStand(board);
  await call(() => { window.__opened = null; window.open = (...args) => { window.__opened = args; return null; }; });
  const xy = await aim(board);
  const armed = await fire(xy);
  const opened = await evx('window.__opened');
  return { ok: !!armed && armed.name === board.name && opened === null, armed: armed && armed.name, navigatedEarly: opened !== null, at: xy.map(Math.round) };
}, { picture: true });

await check('a click on empty sky and Escape both put the offer away', async () => {
  const xy = await aim(board);
  const armedOnce = !!(await fire(xy));
  const afterSky = await fire([640, 4]);          // a patch of empty sky
  const armedTwice = !!(await fire(xy));
  const afterEsc = await call(() => { window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' })); return window.__armed(); });
  return { ok: armedOnce && afterSky === null && armedTwice && afterEsc === null, armedOnce, afterSky, armedTwice, afterEsc };
});

await check('and the pill is the only thing that leaves', async () => {
  await fire(await aim(board));
  return call((a) => {
    window.__opened = null;
    document.getElementById('toast').click();
    return { ok: Array.isArray(window.__opened) && window.__opened[0] === a.url && window.__armed() === null, opened: window.__opened && window.__opened[0], expected: a.url };
  }, { url: board.url });
});

if (vacant.length) {
  const v = vacant[0];
  await check(`a vacant lot's board offers its own claim url (${v.lot})`, async () => {
    await boardStand(v);
    const xy = await aim(v);
    const armed = await fire(xy);
    const afterEsc = await call(() => { window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' })); return window.__armed(); });
    return { ok: !!armed && armed.url === v.claim && afterEsc === null, armed, expected: v.claim, at: xy.map(Math.round) };
  }, { picture: true });
}

// --- blade signs: a shop's name, from the pavement ---------------------------
// The board and a template's fascia are both out of reach where a visitor
// actually stands: walking along the pavement they are edge-on, and at the
// door the ordinary chase camera's frame tops out under every template fascia.
// The blade (city-map.mjs, BLADE) is drawn by the street for every claimed lot,
// so it is measured here for every shop: from its standing point, with the
// camera the page itself gives an arrival (window.__city.teleport, not this
// file's teleport), its DRAWN face — the quads in the street's blade atlas,
// not the numbers in BLADE — must be in the frame and clear of the HUD panel,
// the minimap and the Map button (when it shows). The camera sits 4.0 to 5.2 m back depending on which
// way the lot faces, so every orientation the city has is in the sweep.
const bladeCentre = (l) => {
  const p = lotToWorld(l, BLADE.lx, (BLADE.z[0] + BLADE.z[1]) / 2);
  return [p.x, (BLADE.y[0] + BLADE.y[1]) / 2, p.z];
};
await loop(false);   // through the pavement walk
await check(`from every shop's door, its blade sign is in the frame (${shops.length} shops, the arrival camera)`, async () => {
  const structure = await call((a) => {
    const c = window.__city;
    const blades = c.street.group.children.filter((o) => o.name.startsWith('plot_blades:'));
    // nothing of a blade is in the way of a walk or of the camera's probe:
    // its faces, its panel and its bracket are not colliders (the pole is, to
    // 1.8 m, like the board's post — the pavement walk below shows it is clear)
    const solid = window.__player.all.filter((o) => o.name === 'inst:backing' || o.name.startsWith('plot_blades:')).map((o) => o.name);
    // and a click on either face offers the lot's link, as its board does:
    // two quads per lot, two triangles each
    const mesh = (i) => blades.find((m) => m.name === `plot_blades:${Math.floor(i / 64)}`);
    const answers = a.urls.filter((u, i) => [0, 2].every((q) => mesh(i)?.userData.linkAt(4 * (i % 64) + q)?.url === u)).length;
    return { meshes: blades.length, solid, interactable: blades.every((m) => c.interactables.includes(m)), answers };
  }, { urls: lots.map((l) => l.url) });
  const bad = [];
  let worst = null;
  for (const l of shops) {
    const i = lots.indexOf(l);
    const sp = standingPoint(l);
    const r = await call((a) => {
      const c = window.__city;
      c.teleport({ x: a.sp.x, z: a.sp.z, yaw: a.sp.yaw });
      c.step(30, 1 / 60, a.last);   // projection only; the last shop is drawn for the picture
      c.camera.updateMatrixWorld();
      const mesh = c.street.group.children.find((o) => o.name === `plot_blades:${Math.floor(a.i / 64)}`);
      if (!mesh) return { missing: true };
      // two quads per lot, six vertices each, in manifest order (js/street.js)
      const pos = mesh.geometry.attributes.position;
      const V = c.camera.position.constructor;
      const v = new V();
      const centre = new V();
      const xs = [], ys = [];
      let behind = false;
      for (let k = 0; k < 12; k++) {
        v.fromBufferAttribute(pos, (a.i % 64) * 12 + k).applyMatrix4(mesh.matrixWorld);
        centre.addScaledVector(v, 1 / 12);
        v.project(c.camera);
        if (v.z >= 1) behind = true;
        xs.push(((v.x + 1) / 2) * innerWidth);
        ys.push(((1 - v.y) / 2) * innerHeight);
      }
      const box = [Math.min(...xs), Math.min(...ys), Math.max(...xs), Math.max(...ys)].map(Math.round);
      const rect = (id) => { const e = document.getElementById(id); if (!e || e.hidden) return null; const q = e.getBoundingClientRect(); return q.width && q.height ? [q.left, q.top, q.right, q.bottom] : null; };
      const hits = (q) => !!q && !(box[2] <= q[0] || q[2] <= box[0] || box[3] <= q[1] || q[3] <= box[1]);
      const off = Math.hypot(centre.x - a.want[0], centre.y - a.want[1], centre.z - a.want[2]);
      return {
        box, behind, off: +off.toFixed(3), view: [innerWidth, innerHeight],
        underHud: hits(rect('hud')), underMap: hits(rect('mapbtn')), underMinimap: hits(rect('minimap')),
        camera: +window.__player.camDist.toFixed(2),
      };
    }, { sp, i, want: bladeCentre(l), last: l === shops[shops.length - 1] });
    if (r.missing) { bad.push({ lot: l.slug, missing: true }); continue; }
    const margin = Math.min(r.box[0], r.box[1], r.view[0] - r.box[2], r.view[1] - r.box[3]);
    const ok = !r.behind && margin >= 0 && !r.underHud && !r.underMap && !r.underMinimap && r.off < 0.05;
    if (!ok) bad.push({ lot: l.slug, box: r.box, behind: r.behind, underHud: r.underHud, underMap: r.underMap, underMinimap: r.underMinimap, off: r.off, camera: r.camera });
    if (!worst || margin < worst.margin) worst = { lot: l.slug, margin, box: r.box, camera: r.camera };
  }
  return {
    ok: structure.meshes === Math.ceil(lots.length / 64) && structure.solid.length === 0 && structure.interactable
      && structure.answers === lots.length && bad.length === 0,
    ...structure, tightest: worst, bad: bad.slice(0, 6), badCount: bad.length,
  };
}, { picture: true });

// The blade hangs over the pavement, so the walk is the other half of it:
// along the frontage of every lot on Singularity Boulevard, directly under
// its blade, a real PlayerController at a full stick goes straight past.
const blvdLots = lots.filter((l) => l.road === 'boulevard');
await check(`walking the pavement under the blade signs, nothing is in the way (${blvdLots.length} lots on Singularity Boulevard)`, async () => {
  const lz = (BLADE.z[0] + BLADE.z[1]) / 2 + 0.3;   // under the panel, clear of the board's post
  const bad = [];
  for (const l of blvdLots) {
    const a = lotToWorld(l, BLADE.lx - 4, lz);
    const b = lotToWorld(l, BLADE.lx + 3, lz);
    const ux = (b.x - a.x) / 7, uz = (b.z - a.z) / 7;
    await teleport(a.x, a.z, faceYaw(ux, uz), 5, 2.2, false);
    const r = await walk(1.6, 0, 1, 'none');
    const along = (r.to[0] - a.x) * ux + (r.to[1] - a.z) * uz;
    const aside = Math.abs(-(r.to[0] - a.x) * uz + (r.to[1] - a.z) * ux);
    if (!(along >= 7 && aside < 0.2 && r.nonFinite === 0)) bad.push({ lot: l.slug, along: +along.toFixed(2), aside: +aside.toFixed(2) });
  }
  return { ok: blvdLots.length > 0 && bad.length === 0, blocked: bad.slice(0, 6), blockedCount: bad.length };
});
await loop(true);

// --- the budget, at two fixed vantage points -------------------------------
// On a fresh page: the walks above took the visitor round the stadium, which
// streams in at tier 1 and stays resident for its 20 s grace — a budget
// measured then would be a fact about the venue streamer, not the street.
await open();
for (const [name, pose] of Object.entries(BUDGETS.poses)) {
  await check(`draw budget: ${name}`, async () => {
    await teleport(pose.x, pose.z, pose.yaw, pose.dist, pose.height);
    await call(() => window.__city.step(30, 1 / 60));
    const m = await measure();
    await call(() => window.__city.resume());
    const cap = { calls: limit(pose.calls, lots.length, vacant.length), tris: limit(pose.tris, lots.length, vacant.length) };
    const lightCap = limit(BUDGETS.lights, lots.length);
    return {
      ok: m.peers === 0 && m.calls <= cap.calls && m.tris <= cap.tris
        && m.lights <= lightCap && m.lights >= BUDGETS.lights.floor,
      ...m,
      limits: { ...cap, lights: `${BUDGETS.lights.floor}..${lightCap}` },
      lots: lots.length, vacant: vacant.length,
    };
  }, { picture: true });
}

await check(`every lot's board is cheap by construction (${lots.length} plots + ${vacant.length} vacant, ≤ ${streetCallLimit(lots.length, vacant.length)} draw calls between them)`, async () => {
  const r = await call(() => {
    const c = window.__city;
    // everything the street draws: instanced kinds and board atlases, nothing per lot
    const kinds = c.street.group.children.filter((o) => o.isMesh).map((o) => o.name);
    return { calls: kinds.length, kinds };
  });
  return { ok: r.calls <= streetCallLimit(lots.length, vacant.length), ...r };
});

// --- the light pool --------------------------------------------------------
// The pool exists so the number of visible lights never changes, because that
// number is a shader define: a light switched off mid-street recompiles every
// material under the visitor's feet. Both halves of that promise are testable
// without a GPU, so they are tested.
const blvd = roadSegments(map, 'boulevard')[0];
await check('walking the street never changes the light count or recompiles', async () => {
  const west = [blvd.a[0] + blvd.ux * (blvd.L - 2), blvd.a[1] + blvd.uz * (blvd.L - 2)];
  await teleport(west[0], west[1], faceYaw(-blvd.ux, -blvd.uz));
  // No call in this check draws more than ten frames. On CI's software
  // renderer at 120 lots a drawn frame of the street takes over a second,
  // and a call that runs past its 60 s budget comes back from DevTools as
  // "Internal error (-32603)" (what Runtime.evaluate answers when its
  // timeout stops a script): the warm pass as one 20 s walk drew 40.
  for (let i = 0; i < 4; i++) await walk(5);      // warm pass: everything compiles once
  await teleport(blvd.a[0] + blvd.ux * (blvd.trimA + 1), blvd.a[1] + blvd.uz * (blvd.trimA + 1), faceYaw(blvd.ux, blvd.uz));
  await call(() => {
    const c = window.__city;
    c.pause();
    c.step(30, 1 / 60);
    window.__lightWalk = { programs: [c.renderer.info.programs.length], totals: [], points: [] };
    window.__player.setStick(0, 1);
  });
  // 80 drawn frames, ten to a call (see above); the clock stays paused
  // between calls, so it is the same walk.
  for (let k = 0; k < 8; k++) {
    await call(() => {
      const c = window.__city, w = window.__lightWalk;
      for (let i = 0; i < 10; i++) {
        c.step(15, 1 / 60);
        let all = 0, pt = 0;
        c.scene.traverse((o) => { if (o.isLight && o.visible) { all += 1; if (o.isPointLight) pt += 1; } });
        w.totals.push(all); w.points.push(pt);
        w.programs.push(c.renderer.info.programs.length);
      }
    });
  }
  return call(() => {
    const c = window.__city, w = window.__lightWalk;
    delete window.__lightWalk;
    window.__player.setStick(0, 0);
    c.resume();
    const totals = new Set(w.totals), points = new Set(w.points), programs = new Set(w.programs);
    return {
      // The scene total also carries the avatar's fill and anything a venue is
      // streaming; what the pool promises is that the number never MOVES.
      ok: w.totals.length === 80 && totals.size === 1 && points.size === 1 && programs.size === 1,
      lightCounts: [...totals], pointLights: [...points], pool: c.lights.stats().pool, programs: [...programs],
    };
  });
});

await check('standing on a lot, its own fixtures hold their slots', async () => {
  const lot = lots.find((l) => l.type === 'shop') || lots[0];
  // 90 drawn frames, in calls of 15: all 90 in one call took 45-48 s where
  // it passed and over the 65 s a call may take where it failed (main at
  // b8fbc64 and f7a3bec, 2026-12-19, on a slower runner), so it failed on
  // how long the runner took to draw, not on the slots. In calls of 15 it
  // still took 64 s in all where it passed (a179bff), and one call stalled
  // past 65 s where it failed (PR #298, 2026-12-20): a renderer stall on a
  // slow runner, as in the lot sweep above. So each call gets 180 s here
  // too, and the slowest calls are reported so a stall names where it was.
  const slow = [];
  const timed = async (what, fn) => {
    const t0 = Date.now();
    try { return await fn(); } finally { const ms = Date.now() - t0; if (ms > 10000) slow.push({ what, ms }); }
  };
  callBudget = 180000;
  try {
    await timed('arrive in front of the lot', () => inFront(lot, 0));
    await call(() => window.__city.pause());
    try {
      for (let i = 0; i < 6; i++) await timed(`frames ${i * 15 + 1}-${i * 15 + 15}`, () => call(() => window.__city.step(15, 1 / 60)));
      const st = await call(() => window.__city.lights.stats());
      return { ok: st.onLot !== null && st.reserved > 0, ...st, ...(slow.length ? { slow: slow.sort((a, b) => b.ms - a.ms).slice(0, 3) } : {}) };
    } finally {
      await call(() => window.__city.resume()).catch(() => {});
    }
  } finally {
    callBudget = 60000;
  }
}, { picture: true });

// --- the camera and the clock ----------------------------------------------
// Two things the walk test of 2026-12-15 (docs/agent-presence/walk-test-1.md)
// found by playing, which nothing here measured.
//
// The drag is REAL input, DevTools mouse events, not a call into the
// controls: the bug lived in OrbitControls' own pointer handler, which runs
// update() between frames, and only a real pointer reaches it.
await open();
const drag = async (dx) => {
  const [, H] = await call(() => [innerWidth, innerHeight]);
  const y = Math.round(H * 0.62);
  const x0 = 640;
  const mouse = (type, x, extra) => page.send('Input.dispatchMouseEvent', { type, x, y, button: 'left', ...extra });
  await mouse('mousePressed', x0, { buttons: 1, clickCount: 1 });
  for (let i = 1; i <= 30; i++) {
    await mouse('mouseMoved', x0 + (dx * i) / 30, { buttons: 1 });
    await call(() => window.__city.step(1, 1 / 60, false));     // a 60 fps drag: a tick, not a drawn frame
  }
  await mouse('mouseReleased', x0 + dx, { buttons: 0, clickCount: 1 });
};
const cam = () => call(() => {
  const p = window.__player;
  return { want: +p.camWant.toFixed(2), dist: +p.camDist.toFixed(2), fp: p.firstPerson };
});
// With the loop stopped (see `loop`), each move of the drag is followed by
// exactly one tick of 1/60 s, which is what the drag above says it is. With
// the loop running, a frame of real time could land between any two moves.
await loop(false);
await check('a drag that swings the camera into a shopfront leaves the zoom alone, and turning back restores the view', async () => {
  // Beside a shop's door, walked up against its frontage, the camera behind
  // in the road; then half a turn (a drag of half the view's height), which
  // puts the camera between the visitor and the wall. The first shop whose
  // frontage really gets into the lens is the one that tests anything.
  const tried = [];
  for (const shop of shops.slice(0, 4)) {
    const p = lotToWorld(shop, 3, 8);
    await teleport(p.x, p.z, shop.yaw + Math.PI, 5, 2.2, false);
    await walk(2, 0, 0.6, 'none');                        // until the frontage stops you
    const start = await cam();
    const half = await call(() => Math.round(innerHeight / 2));
    await drag(half);
    await call(() => window.__city.step(60, 1 / 60));
    const jammed = await cam();
    await drag(-half);
    await call(() => window.__city.step(240, 1 / 60));   // the hold, then out at 2 m/s
    const back = await cam();
    tried.push({ shop: shop.slug, start, jammed, back });
    if (jammed.dist > start.want * 0.5) continue;        // no wall in the lens here
    return {
      // the wall pulled the camera in, but the zoom is still the visitor's,
      // they were not dropped into first person, and turning away gave the
      // shot back
      ok: Math.abs(jammed.want - start.want) < 0.05 && !jammed.fp && !back.fp && back.dist > start.want * 0.9,
      shop: shop.slug, start, jammed, back,
    };
  }
  return { ok: false, why: 'no shop frontage got into the lens, so nothing was tested', tried };
}, { picture: true });
await loop(true);

// Below 20 fps the render loop used to cap each frame at 0.05 s, so the world
// ran slow and a held key walked 2.3 m/s at 15 fps, 1.5 at 10. Here the loop
// itself runs at exactly 10 fps (requestAnimationFrame and the clock taken
// over, so frame() sees 0.1 s a frame whatever this renderer manages) and
// must walk as far as __step does in sixtieths.
await check('walking speed does not depend on the frame rate (the render loop at 10 fps against __step)', async () => {
  const r = await call(() => {
    const c = window.__city, p = window.__player, s = c.spawn;
    const go = (run) => {
      c.teleport({ x: s.x, z: s.z, yaw: s.yaw });
      c.step(5, 1 / 60);
      const x0 = p.pos.x, z0 = p.pos.z;
      p.setStick(0, 0.6);
      run();
      p.setStick(0, 0);
      return Math.hypot(p.pos.x - x0, p.pos.z - z0);
    };
    const stepped = go(() => c.step(90, 1 / 60));        // 1.5 s
    c.pause();
    const raf = window.requestAnimationFrame, caf = window.cancelAnimationFrame, now = performance.now;
    let t = now.call(performance), pending = null;
    const tick = () => { t += 100; const f = pending; pending = null; if (f) f(t); };
    window.requestAnimationFrame = (f) => { pending = f; return 1; };
    window.cancelAnimationFrame = () => { pending = null; };
    performance.now = () => t;
    let looped = 0;
    try {
      c.resume();
      tick();                                            // the time since the last real frame
      looped = go(() => { for (let i = 0; i < 15; i++) tick(); });   // 1.5 s at 10 fps
    } finally {
      c.pause();
      window.requestAnimationFrame = raf; window.cancelAnimationFrame = caf; performance.now = now;
      c.resume();
    }
    return { stepped: +stepped.toFixed(2), looped: +looped.toFixed(2) };
  });
  return { ok: r.stepped > 3 && Math.abs(r.looped - r.stepped) <= 0.05 * r.stepped, ...r };
});

// The camera's easing after a drag used to be a share per update, so at
// 10 fps a turn was only two thirds done a second later (and at the 2 fps of
// walk test 2's pane, still turning half a minute on). The same loop at
// exactly 10 fps must settle a turn as far in one second as __step does.
// Damping is on for this check only: open() turns it off for the walk.
await check('a drag settles as fast at 10 fps as at 60 (the camera\'s easing counts seconds)', async () => {
  const r = await call(() => {
    const c = window.__city, ctl = c.controls, s = c.spawn;
    const wrap = (a) => Math.atan2(Math.sin(a), Math.cos(a));
    const settle = () => { ctl.enableDamping = false; ctl.update(); ctl.enableDamping = true; };
    const turn = (run) => {
      c.teleport({ x: s.x, z: s.z, yaw: s.yaw });
      c.step(10, 1 / 60);
      settle();
      const a0 = ctl.getAzimuthalAngle();
      ctl.rotateLeft(1);                                 // what a long drag hands the controls
      run();
      const done = Math.abs(wrap(ctl.getAzimuthalAngle() - a0));
      settle();
      return done;
    };
    ctl.enableDamping = true;
    let stepped = 0, looped = 0;
    const raf = window.requestAnimationFrame, caf = window.cancelAnimationFrame, now = performance.now;
    try {
      stepped = turn(() => c.step(60, 1 / 60));          // 1 s in sixtieths
      c.pause();
      let t = now.call(performance), pending = null;
      const tick = () => { t += 100; const f = pending; pending = null; if (f) f(t); };
      window.requestAnimationFrame = (f) => { pending = f; return 1; };
      window.cancelAnimationFrame = () => { pending = null; };
      performance.now = () => t;
      c.resume();
      tick();                                            // the time since the last real frame
      looped = turn(() => { for (let i = 0; i < 10; i++) tick(); });   // 1 s at 10 fps
    } finally {
      c.pause();
      window.requestAnimationFrame = raf; window.cancelAnimationFrame = caf; performance.now = now;
      ctl.enableDamping = false;
      c.resume();
    }
    return { stepped: +stepped.toFixed(3), looped: +looped.toFixed(3) };
  });
  return { ok: r.stepped > 0.9 && r.looped > 0.9 && Math.abs(r.looped - r.stepped) < 0.05, ...r };
});

// While the body walks by itself the camera comes round to look along the
// way (docs/agent-presence/design.md, Robin 2026-12-16): walk test 2 saw only
// ~8 m ahead because the camera kept facing the shopfronts. Keys steer
// relative to the camera, so they never turn it; a drag during a walk hands
// the camera back for the rest of that walk.
await check('a walk turns the camera to look along the way; a drag hands it back; keys never turn it', async () => {
  const r = await call(() => {
    // undrawn throughout: what is read is where the rig points, not a picture
    const c = window.__city, p = window.__player, s = c.spawn, cv = c.renderer.domElement;
    const az = () => Math.atan2(p.camDir.x, p.camDir.z);
    const wrap = (a) => Math.atan2(Math.sin(a), Math.cos(a));
    const aside = () => {
      c.teleport({ x: s.x, z: s.z, yaw: s.yaw });
      c.step(10, 1 / 60, false);
      c.controls.rotateLeft(Math.PI / 2);   // the camera off to one side (damping is off here)
      c.controls.update();
      c.step(2, 1 / 60, false);
      return az();
    };
    const fx = Math.sin(s.yaw), fz = Math.cos(s.yaw);
    const want = Math.atan2(-fx, -fz);      // the rig behind a walk along the spawn's facing
    c.pause();
    try {
      aside();
      p.walkTo(p.pos.x + fx * 10, p.pos.z + fz * 10);
      const start = Math.abs(wrap(az() - want));
      c.step(60, 1 / 60, false);
      const oneSec = Math.abs(wrap(az() - want));
      let f = 0;
      while (p.goal && f < 600) { c.step(10, 1 / 60, false); f += 10; }
      const end = Math.abs(wrap(az() - want));
      const arrived = p.lastWalk;
      // a drag ten frames into a walk: no more turning for the rest of it
      aside();
      p.walkTo(p.pos.x + fx * 10, p.pos.z + fz * 10);
      c.step(10, 1 / 60, false);
      const ev = (type, x) => cv.dispatchEvent(new PointerEvent(type, { clientX: x, clientY: 300, bubbles: true, button: 0, buttons: 1, pointerId: 11 }));
      ev('pointerdown', 400); ev('pointermove', 440); ev('pointerup', 440);
      const handed = !!p.goal && p.goal.look === false;
      const d0 = az();
      c.step(60, 1 / 60, false);
      const drift = Math.abs(wrap(az() - d0));
      p.stopWalk();
      // a second of strafing leaves the camera where it was
      const k0 = aside();
      p.keys.add('KeyD');
      c.step(60, 1 / 60, false);
      p.keys.clear();
      c.step(5, 1 / 60, false);
      const keys = Math.abs(wrap(az() - k0));
      return { start: +start.toFixed(3), oneSec: +oneSec.toFixed(3), end: +end.toFixed(3), arrived, handed, drift: +drift.toFixed(4), keys: +keys.toFixed(4) };
    } finally {
      c.resume();
    }
  });
  return { ok: r.start > 1.2 && r.oneSec < 0.3 && r.end < 0.02 && r.arrived === 'arrived' && r.handed && r.drift < 0.01 && r.keys < 0.01, ...r };
});

// "Walk there" on the map (Robin 2026-12-16): every lot has a way along the
// roads from the spawn, every point of it inside the walkable world, ending
// on the spot outside the lot that a jump lands on. Computed, not walked:
// walking all of them is minutes on a runner.
await check(`every lot has a way along the roads from the spawn, inside the world (${everyLot.length} lots)`, async () => {
  const r = await call(() => {
    const c = window.__city, s = c.spawn, w = c.world;
    c.teleport({ x: s.x, z: s.z, yaw: s.yaw });
    const bad = [];
    let longest = 0;
    for (const lot of Object.values(w.lots)) {
      const way = c.wayTo(lot.id);
      const sp = w.standingPoint(lot);
      const end = way && way.points[way.points.length - 1];
      const out = way ? way.points.filter((q) => !w.contains(q.x, q.z)).length : -1;
      if (!way || !Number.isFinite(way.length) || Math.hypot(end.x - sp.x, end.z - sp.z) > 0.01 || out) bad.push({ lot: lot.id, way: !!way, out });
      else longest = Math.max(longest, way.length);
    }
    return { lots: Object.keys(w.lots).length, bad: bad.slice(0, 8), badCount: bad.length, longest: Math.round(longest) };
  });
  return { ok: r.lots === everyLot.length && r.badCount === 0, ...r };
});

// ...and walked once, through the map's own card: from the spawn to the
// nearest lot whose way goes round a roundabout. The map is opened the way a
// visitor opens it from the world, a click on the minimap (the old Map button
// hides while the minimap is up: one way in, Robin 2026-12-16). The map
// closes, the body walks the whole way at walking pace and ends on the spot,
// turned to face the lot with the camera behind it.
await check('the minimap opens the map, and Walk there walks the roads, round a roundabout, and ends facing the lot', async () => {
  const r = await evx(`(async () => {
    const c = window.__city, p = window.__player, s = c.spawn, m = c.world.map;
    const wrap = (a) => Math.atan2(Math.sin(a), Math.cos(a));
    c.teleport({ x: s.x, z: s.z, yaw: s.yaw });
    c.step(10, 1 / 60, false);
    const rings = (m.roundabouts || []).map((r) => [m.nodes[r.at], r.outer_r]);
    let pick = null;
    for (const id of Object.keys(c.world.lots)) {
      const w = c.wayTo(id);
      if (w && w.points.some((q) => rings.some(([n, R]) => Math.hypot(q.x - n[0], q.z - n[1]) < R))
        && (!pick || w.length < pick.length)) pick = w;
    }
    const mapBtnShown = getComputedStyle(document.getElementById('mapbtn')).display !== 'none';
    document.getElementById('minimap').click();
    const t0 = Date.now();
    while (!window.__overview && Date.now() - t0 < 8000) await new Promise((r) => setTimeout(r, 50));
    window.__overview.openCard(pick.lot);
    const btn = document.querySelector('#overview .ov-card [data-walkto]');
    const button = btn ? btn.textContent : null;
    const jump = document.querySelector('#overview .ov-card [data-enter]')?.textContent || null;
    btn?.click();
    c.pause();                     // closing the map restarted the render loop
    const walking = !!p.goal;
    let secs = 0;
    while (p.goal && secs < pick.length / 3.2 + 20) { c.step(20, 0.05, false); secs += 1; }
    const end = pick.points[pick.points.length - 1];
    const out = {
      lot: pick.lot, metres: Math.round(pick.length), mapBtnShown, button, jump, walking, secs, said: p.lastWalk,
      off: +Math.hypot(p.pos.x - end.x, p.pos.z - end.z).toFixed(2),
      facing: +Math.abs(wrap(p.yaw - pick.face)).toFixed(3),
      camera: +Math.abs(wrap(Math.atan2(p.camDir.x, p.camDir.z) - pick.face - Math.PI)).toFixed(3),
    };
    await new Promise((r) => setTimeout(r, 300));
    out.mapGone = !document.getElementById('overview');
    c.step(1, 1 / 60);             // the arrival, drawn for the picture
    c.resume();
    return out;
  })()`, 180000);
  return {
    ok: !r.mapBtnShown && /^Walk there · \d+ m$/.test(r.button || '') && r.jump === 'Jump there' && r.walking && r.mapGone
      && r.said === 'arrived' && r.off < 0.5 && r.facing < 0.05 && r.camera < 0.1
      && r.secs <= Math.ceil(r.metres / 3.2) + 4,
    ...r,
  };
}, { picture: true });

// Walking a road's centre line into a roundabout goes ROUND the island. The
// kerb is taller than a step on purpose, and movement is clamped per axis,
// which slides along a wall but not round a circle: head on, you stopped
// dead against the kerb and stayed there (Robin, 2026-12-16). From every arm
// of every roundabout, the stick held forward for six seconds must carry the
// body past the island's far side and never leave it standing still short
// of it.
const arms = (map.roundabouts || []).flatMap((r) => roundaboutArms(map, r)
  .map((a) => ({ id: `${r.id}/${a.road}`, c: map.nodes[r.at], ang: a.ang, start: r.outer_r + 2, island: r.island_r })));
await check(`walking into a roundabout goes round the island, from every arm (${arms.length})`, async () => {
  const rows = await call((arms) => {
    const c = window.__city, p = window.__player;
    c.pause();
    const out = [];
    for (const a of arms) {
      const ux = Math.cos(a.ang), uz = Math.sin(a.ang);          // centre -> arm
      c.teleport({ x: a.c[0] + ux * a.start, z: a.c[1] + uz * a.start, yaw: Math.atan2(-ux, -uz) });
      c.step(5, 1 / 60, false);
      c.walk(0, 1);
      let past = -Infinity, stalls = 0, last = [p.pos.x, p.pos.z];
      for (let i = 0; i < 120; i++) {
        c.step(3, 1 / 60, false);
        const prog = -((p.pos.x - a.c[0]) * ux + (p.pos.z - a.c[1]) * uz);   // metres past the centre
        past = Math.max(past, prog);
        if (i % 20 === 19) {
          if (prog < a.island && Math.hypot(p.pos.x - last[0], p.pos.z - last[1]) < 0.3) stalls += 1;
          last = [p.pos.x, p.pos.z];
        }
      }
      c.walk(0, 0);
      out.push({ id: a.id, past: +past.toFixed(1), island: a.island, stalls });
    }
    c.resume();
    return out;
  }, arms);
  const bad = rows.filter((r) => r.past < r.island + 0.5 || r.stalls > 0);
  return { ok: rows.length === arms.length && arms.length > 0 && bad.length === 0, arms: rows.length, bad: bad.slice(0, 4) };
});

// --- Central Plaza: the square the city's events are held in ----------------
// An open paved square with lots round it, where agents meet (the first event:
// 2026-12-22). Three things a visitor there depends on: they can get there on
// foot from where they arrive, every lot round it can be stood in front of on
// the paving, and the city still draws cheaply from the middle of it (that one
// is a pose in lib/qa-budgets.mjs, measured with the others above).
for (const sq of squares(map)) {
  const mine = (plat.roads[sq.road]?.lots || []).map((id) => plat.lots[id]);
  const far = mine.reduce((a, l) => (!a || Math.hypot(l.x - map.spawn.x, l.z - map.spawn.z) > Math.hypot(a.x - map.spawn.x, a.z - map.spawn.z) ? l : a), null);
  // Walked, not computed: from the spawn by "Walk there" to the lot round the
  // square furthest from it, along the roads, into the square and across it;
  // then from that lot straight across the square to the one opposite, which
  // is the walk people make there.
  await check(`${sq.name} is reachable from the spawn: Walk there walks into it and across it (${far?.id})`, async () => {
    const r = await evx(`(async () => {
      const c = window.__city, p = window.__player, s = c.spawn;
      const sq = ${JSON.stringify({ min: sq.min, max: sq.max })};
      const inSq = (x, z) => x >= sq.min[0] && x <= sq.max[0] && z >= sq.min[1] && z <= sq.max[1];
      c.pause();
      const go = (id) => {
        const way = c.wayTo(id);
        const ok = c.walkToLot(id);
        let secs = 0;
        while (p.goal && secs < (way ? way.length : 0) / 3.2 + 20) { c.step(20, 0.05, false); secs += 1; }
        const sp = c.world.standingPoint(c.world.lotById(id));
        return { lot: id, metres: way ? Math.round(way.length) : null, started: ok, said: p.lastWalk, secs,
          out: way ? way.points.filter((q) => !c.world.contains(q.x, q.z)).length : -1,
          off: +Math.hypot(p.pos.x - sp.x, p.pos.z - sp.z).toFixed(2), y: +p.pos.y.toFixed(2), onPaving: inSq(p.pos.x, p.pos.z) };
      };
      c.teleport({ x: s.x, z: s.z, yaw: s.yaw });
      c.step(5, 1 / 60, false);
      const there = go(${JSON.stringify(far?.id)});
      const across = go(${JSON.stringify(mine.find((l) => Math.abs(l.yaw - far?.yaw) > 3)?.id || mine[0]?.id)});
      c.step(1, 1 / 60);
      c.resume();
      return { there, across };
    })()`, 180000);
    const fine = (w) => w.started && w.said === 'arrived' && w.out === 0 && w.off < 0.5 && w.onPaving && Math.abs(w.y - 0.3) < 0.05;
    return { ok: fine(r.there) && fine(r.across) && r.across.metres < 40, ...r };
  }, { picture: true });

  // Every lot round the square, from the spot /lot/<id> lands a visitor on:
  // it is on the paving (inside the square, at the paving's height), and a
  // visitor can step from it in every direction they would — at the lot, back
  // into the square, and along the row both ways — without meeting a post.
  await check(`every ${sq.name} lot's standing point is on the paving and clear (${mine.length} lots)`, async () => {
    const rows = await call((a) => {
      const c = window.__city, p = window.__player;
      const inSq = (x, z) => x >= a.min[0] && x <= a.max[0] && z >= a.min[1] && z <= a.max[1];
      c.pause();
      const out = [];
      for (const id of a.ids) {
        const l = c.world.lotById(id);
        const sp = c.world.standingPoint(l);
        const fwd = [Math.sin(sp.yaw), Math.cos(sp.yaw)];             // the way the visitor faces: the lot
        const dirs = { lot: fwd, square: [-fwd[0], -fwd[1]], left: [-fwd[1], fwd[0]], right: [fwd[1], -fwd[0]] };
        const steps = {};
        let y = null;
        for (const [k, d] of Object.entries(dirs)) {
          c.teleport({ x: sp.x, z: sp.z, yaw: Math.atan2(d[0], d[1]) });
          c.step(6, 1 / 60, false);
          if (y === null) y = +p.pos.y.toFixed(3);
          const x0 = p.pos.x, z0 = p.pos.z;
          c.walk(0, 1);
          c.step(48, 1 / 60, false);                                   // 0.8 s: a couple of metres
          c.walk(0, 0);
          steps[k] = +(((p.pos.x - x0) * d[0]) + ((p.pos.z - z0) * d[1])).toFixed(2);
        }
        out.push({ id, inSq: inSq(sp.x, sp.z), y, steps });
      }
      c.resume();
      return out;
    }, { ids: mine.map((l) => l.id), min: sq.min, max: sq.max });
    const bad = rows.filter((r) => !r.inSq || Math.abs(r.y - 0.3) > 0.05 || Object.values(r.steps).some((v) => v < 1.0));
    return { ok: rows.length === mine.length && mine.length > 0 && bad.length === 0, lots: rows.length, bad: bad.slice(0, 4) };
  });

  // No invisible walls (Robin, Polydance OTRA-1, 2026-12-19). From behind the
  // lots on the square's east side, across the open ground to the next street
  // (33 m of it when this was written, past anything the fence's closing
  // fills), then from behind its far side straight out of the city into the
  // dark, far enough that the ground plane has to come along. Ground off the
  // city's footprint looks like the ground on it, so it walks like it too;
  // only something solid stops you.
  await check(`no invisible walls round ${sq.name}: across the open ground east, and out of the city north`, async () => {
    const r = await call((a) => {
      const c = window.__city, p = window.__player, w = c.world, g = c.groundPlane;
      c.pause();
      const go = (x, z, yaw, secs) => {
        c.teleport({ x, z, yaw });
        c.step(6, 1 / 60, false);
        const x0 = p.pos.x, z0 = p.pos.z;
        let off = 0, minY = p.pos.y, maxY = p.pos.y;
        c.walk(0, 1);
        for (let i = 0; i < secs * 60; i += 6) {
          c.step(6, 1 / 60, false);
          if (!w.contains(p.pos.x, p.pos.z)) off += 1;
          minY = Math.min(minY, p.pos.y); maxY = Math.max(maxY, p.pos.y);
        }
        c.walk(0, 0);
        return { from: [+x0.toFixed(1), +z0.toFixed(1)], to: [+p.pos.x.toFixed(1), +p.pos.z.toFixed(1)],
          progressed: +((p.pos.x - x0) * Math.sin(yaw) + (p.pos.z - z0) * Math.cos(yaw)).toFixed(1),
          offFootprint: off, minY: +minY.toFixed(2), maxY: +maxY.toFixed(2) };
      };
      const mid = (a.min[1] + a.max[1]) / 2;
      // east: starting in the yard behind the east row, facing +x
      const east = go(a.max[0] + 12.5, mid, Math.PI / 2, 7);
      east.gapOffFootprint = !w.contains(a.max[0] + 25, mid);
      // north: from behind the far row, 40 s at a full stick (about 220 m)
      const north = go((a.min[0] + a.max[0]) / 2, a.max[1] + 12.5, 0, 40);
      const reach = w.reach;
      north.ground = [g.position.x, g.position.z];
      // the plane's edge is still past the fog line from where they stand
      north.groundUnder = Math.max(Math.abs(p.pos.x - g.position.x), Math.abs(p.pos.z - g.position.z))
        <= g.geometry.parameters.width / 2 - w.presets.fog[1];
      north.pastReach = Math.hypot(p.pos.x, p.pos.z) > reach;
      c.teleport({ x: c.spawn.x, z: c.spawn.z, yaw: c.spawn.yaw });
      c.step(6, 1 / 60, false);
      c.resume();
      return { east, north, reach: Math.round(reach) };
    }, { min: sq.min, max: sq.max });
    const { east, north } = r;
    const eastOk = east.gapOffFootprint && east.offFootprint > 0 && east.progressed >= 28 && east.minY > -0.2;
    const northOk = north.offFootprint > 0 && north.progressed >= 200 && north.minY > -0.2 && north.maxY < 0.5
      && north.pastReach && north.groundUnder;
    return { ok: eastOk && northOk, ...r };
  }, { picture: true });
}

// --- the HUD, on the three surfaces it ships to -----------------------------
// Invariants the HUD has broken before: the movement hint must survive every
// trim (an embed with no hint is a city nobody can walk), the stick exists
// only for a coarse pointer, and nothing may scroll sideways.
await open();
await check('desktop HUD: keys shown, no stick, nothing sideways', async () => {
  const a = await call(() => window.__city.audit());
  return {
    ok: a.hud && a.controls && a.kbd && !a.touch && !a.stick && !a.overflowX && /walk/i.test(a.controlsText),
    viewport: a.viewport, controls: a.controlsText.slice(0, 60), stick: a.stick, overflowX: a.overflowX,
  };
});

// The full panel sat over the top of the view, where the big shop signs are
// (the walk test of 2026-12-15). Once the visitor has walked it folds to its
// title line, and "?" is the way back to everything it said.
await check('desktop HUD: folds to its title once you have walked, "?" opens it again', async () => {
  const before = await call(() => window.__city.audit());
  await walk(3, 0, 0.6);
  const folded = await call(() => window.__city.audit());
  const opened = await call(() => { document.getElementById('hud-help').click(); return window.__city.audit(); });
  const again = await call(() => { document.getElementById('hud-help').click(); return window.__city.audit(); });
  return {
    ok: !before.folded && before.controls && !before.help
      && folded.folded && !folded.controls && !folded.stats && !folded.meta && !!folded.help && folded.hudRect.h <= 48
      && opened.helpOpen && opened.controls && opened.stats && opened.meta && /walk/i.test(opened.controlsText)
      && !again.helpOpen && !again.controls,
    walked: folded.walked, heights: { before: before.hudRect.h, folded: folded.hudRect.h, opened: opened.hudRect.h },
    help: folded.help,
  };
}, { picture: true });

// The minimap (js/minimap.js; walk test 3, 2026-12-16, opened the full map
// eight times in one walk to learn which way it faced). It is heading-up:
// what the camera looks at is drawn straight above the visitor, what is to
// the camera's right is to the right. Both are measured against the camera
// itself (its own matrix), and the building you were sent to must be drawn
// ahead of you with its name on it; after a quarter turn of the camera, off
// to one side. A 2D canvas, so it is in no draw budget: what can go wrong is
// the picture, and the corner it sits in.
await check('the minimap: in its corner clear of the HUD, heading-up, the shop in front drawn ahead and named', async () => {
  const shop = lots[0];
  const r = await call((slug) => {
    const c = window.__city, p = window.__player, m = c.minimap, V = c.world.THREE.Vector3;
    const flat = (v) => { const h = Math.hypot(v.x, v.z) || 1; return { x: v.x / h, z: v.z / h }; };
    const wrap = (a) => Math.atan2(Math.sin(a), Math.cos(a));
    const read = (lot) => {
      const f = flat(c.camera.getWorldDirection(new V()));
      const rt = flat(new V().setFromMatrixColumn(c.camera.matrixWorld, 0));
      const at = (dx, dz) => m.project(p.pos.x + dx, p.pos.z + dz);
      const st = m.state();
      return { ahead: at(f.x * 10, f.z * 10), right: at(rt.x * 10, rt.z * 10), lot: m.project(lot.x, lot.z),
        heading: st.heading, labels: st.labels.map((l) => l.name), road: st.road, failed: st.failed, scale: st.scale };
    };
    c.teleport(slug);
    c.step(2, 1 / 60);
    const held = c.lots.find((l) => l.slug === slug);
    const lot = c.lotById(held.lot);
    const before = read(lot);
    c.controls.rotateLeft(Math.PI / 2);
    c.controls.update();
    c.step(2, 1 / 60);
    const after = read(lot);
    const a = c.audit();
    return {
      name: held.name.toUpperCase(), roadName: (c.world.map.roads.find((q) => q.id === lot.road) || {}).name || null,
      turned: +Math.abs(wrap(after.heading - before.heading)).toFixed(3), before, after,
      rect: a.minimap, hud: a.hudRect, topbar: a.topbar, mapbtn: a.mapbtn, mute: a.mute, viewport: a.viewport,
    };
  }, shop.slug);
  const overlaps = (p, q) => !!p && !!q && !(p.x + p.w <= q.x || q.x + q.w <= p.x || p.y + p.h <= q.y || q.y + q.h <= p.y);
  const inView = (q) => !!q && q.x >= 0 && q.y >= 0 && q.x + q.w <= r.viewport[0] + 1 && q.y + q.h <= r.viewport[1] + 1;
  const px = (q, x, y) => Math.abs(q.x - x) <= 1 && Math.abs(q.y - y) <= 1;
  const straight = (v) => px(v.ahead, 0, -10 * v.scale) && px(v.right, 10 * v.scale, 0);
  const named = r.before.labels.some((n) => r.name.startsWith(n.replace(/…$/, '')));
  return {
    ok: inView(r.rect) && !overlaps(r.rect, r.hud) && !overlaps(r.rect, r.mapbtn) && !overlaps(r.rect, r.mute)
      && !r.before.failed && !r.after.failed && straight(r.before) && straight(r.after)
      && Math.abs(r.before.lot.x) < 2 && r.before.lot.y < -10 && named && r.before.road === r.roadName
      && Math.abs(r.turned - Math.PI / 2) < 0.05 && Math.abs(r.after.lot.y) < 3 && Math.abs(r.after.lot.x) > 10,
    named, turned: r.turned, rect: r.rect,
    before: { ahead: r.before.ahead, right: r.before.right, lot: r.before.lot, road: r.before.road, labels: r.before.labels.slice(0, 4) },
    after: { ahead: r.after.ahead, right: r.after.right, lot: r.after.lot },
  };
}, { picture: true });

// ...and a walk under way: "Walk there" to the farthest lot by road puts the
// end of the walk on the rim with how far it still is, and stopping takes it
// away again.
await check('the minimap: a long walk shows its end on the rim with the metres left, and stopping clears it', async () => {
  const r = await call(() => {
    const c = window.__city, p = window.__player, m = c.minimap, s = c.spawn;
    c.teleport({ x: s.x, z: s.z, yaw: s.yaw });
    c.step(2, 1 / 60);
    let far = null;
    for (const id of Object.keys(c.world.lots)) {
      const w = c.wayTo(id);
      if (w && (!far || w.length > far.length)) far = { id, length: w.length };
    }
    c.walkToLot(far.id);
    c.step(2, 1 / 60);
    const st = m.state();
    p.stopWalk();
    c.step(1, 1 / 60);
    return { lot: far.id, metres: Math.round(far.length), pin: st.pin, R: st.size / 2, after: m.state().pin };
  });
  return {
    ok: !!r.pin && r.pin.rim && Math.abs(Math.hypot(r.pin.x, r.pin.y) - (r.R - 9)) < 1.5
      && Math.abs(r.pin.metres - r.metres) < 5 && r.after === null,
    ...r,
  };
});

await check('phone HUD: the stick is there, in view, and the hint says so', async () => {
  // Metrics AND touch AND the coarse-pointer media query — the last is what
  // actually gates the stick, so it is asserted rather than assumed.
  await page.send('Emulation.setDeviceMetricsOverride', { width: 390, height: 844, deviceScaleFactor: 3, mobile: true, screenWidth: 390, screenHeight: 844 });
  await page.send('Emulation.setTouchEmulationEnabled', { enabled: true, maxTouchPoints: 5 });
  await page.send('Emulation.setEmulatedMedia', { features: [{ name: 'pointer', value: 'coarse' }, { name: 'hover', value: 'none' }] }).catch(() => {});
  await open('phone=1');
  const a = await call(() => { window.__city.step(30, 1 / 60); return window.__city.audit(); });
  const inView = (r) => !!r && r.x >= 0 && r.y >= 0 && r.x + r.w <= a.viewport[0] + 1 && r.y + r.h <= a.viewport[1] + 1;
  return {
    ok: a.coarse && a.hud && a.controls && a.touch && !a.kbd && a.stick
      && inView(a.stickRect) && inView(a.topbar) && !a.overflowX && /stick/i.test(a.controlsText),
    coarse: a.coarse, viewport: a.viewport, stick: a.stickRect, topbar: a.topbar,
    controls: a.controlsText.slice(0, 60), overflowX: a.overflowX,
  };
}, { picture: true });

// A phone's bottom-left is the stick's, so the minimap takes the other
// corner, over the mute button; it must stay in view and on nothing.
await check('phone: the minimap is in view, clear of the stick, the mute button and the panel', async () => {
  const a = await call(() => { window.__city.step(2, 1 / 60); return { ...window.__city.audit(), mm: window.__city.minimap.state() }; });
  const overlaps = (p, q) => !!p && !!q && !(p.x + p.w <= q.x || q.x + q.w <= p.x || p.y + p.h <= q.y || q.y + q.h <= p.y);
  const inView = (r) => !!r && r.x >= 0 && r.y >= 0 && r.x + r.w <= a.viewport[0] + 1 && r.y + r.h <= a.viewport[1] + 1;
  return {
    ok: !!a.minimap && inView(a.minimap) && !overlaps(a.minimap, a.stickRect) && !overlaps(a.minimap, a.mute)
      && !overlaps(a.minimap, a.hudRect) && !overlaps(a.minimap, a.mapbtn) && a.mm.size >= 90 && !a.mm.failed,
    minimap: a.minimap, size: a.mm.size, stick: a.stickRect, mute: a.mute, hud: a.hudRect, viewport: a.viewport,
  };
});

// The phone panel used to fill nearly half the screen with render stats and
// housekeeping prose, and the Map button — an inline anchor, so its height was
// ignored — wrapped onto a second row and painted over the panel's corner.
// Both are asserted here because both were visible on a real phone and green
// in CI: what the check did not measure, it could not see. Since 2026-12-16
// the way to the map is the minimap, and the button stays hidden under it.
await check('phone HUD: one short panel, the minimap the way to the map, nothing on top of anything', async () => {
  const a = await call(() => window.__city.audit());
  const overlaps = (p, q) => !!p && !!q && !(p.x + p.w <= q.x || q.x + q.w <= p.x || p.y + p.h <= q.y || q.y + q.h <= p.y);
  const inView = (r) => !!r && r.x >= 0 && r.y >= 0 && r.x + r.w <= a.viewport[0] + 1 && r.y + r.h <= a.viewport[1] + 1;
  const share = a.hudRect ? a.hudRect.h / a.viewport[1] : 1;
  return {
    // collapsed: the city gets the screen, and the panel still says how to move
    ok: share <= 0.2 && !a.stats && !a.meta && a.controls && /walk/i.test(a.controlsText)
      // the way to the map is a real touch target, in view, clear of the
      // panel, and the only one
      && !!a.minimap && a.minimap.h >= 44 && inView(a.minimap) && !overlaps(a.minimap, a.hudRect) && !a.mapbtn
      // and the rest is one tap away
      && !!a.help && a.help.h >= 34,
    sharePct: Math.round(share * 100), hud: a.hudRect, minimap: a.minimap, mapbtn: a.mapbtn, help: a.help,
    stats: a.stats, meta: a.meta, controls: a.controlsText,
  };
}, { picture: true });

await check('phone HUD: "?" opens the rest and closes it again', async () => {
  const opened = await call(() => {
    document.getElementById('hud-help').click();
    const a = window.__city.audit();
    return { open: a.helpOpen, stats: a.stats, meta: a.meta, text: a.controlsText,
      aria: document.getElementById('hud-help').getAttribute('aria-expanded') };
  });
  const closed = await call(() => {
    document.getElementById('hud-help').click();
    const a = window.__city.audit();
    return { open: a.helpOpen, stats: a.stats, meta: a.meta, share: a.hudRect.h / a.viewport[1] };
  });
  return {
    ok: opened.open && opened.stats && opened.meta && opened.aria === 'true' && /pinch/i.test(opened.text)
      && !closed.open && !closed.stats && !closed.meta && closed.share <= 0.2,
    opened, closed,
  };
});

await check('phone HUD: after a walk it folds to the title line, and "?" still opens everything', async () => {
  await walk(3, 0, 0.6);
  const folded = await call(() => window.__city.audit());
  const opened = await call(() => { document.getElementById('hud-help').click(); return window.__city.audit(); });
  await call(() => document.getElementById('hud-help').click());
  const share = folded.hudRect.h / folded.viewport[1];
  return {
    ok: folded.folded && !folded.controls && !!folded.help && folded.help.h >= 34 && share <= 0.07
      && opened.controls && opened.stats && opened.meta,
    sharePct: +(share * 100).toFixed(1), hud: folded.hudRect,
    opened: { controls: opened.controls, stats: opened.stats, meta: opened.meta },
  };
}, { picture: true });

// back to the desk before anything else measures
await page.send('Emulation.setEmulatedMedia', { features: [] }).catch(() => {});
await page.send('Emulation.setTouchEmulationEnabled', { enabled: false });
await page.send('Emulation.setDeviceMetricsOverride', { width: 1280, height: 720, deviceScaleFactor: 1, mobile: false });

// --- arrival modes ---------------------------------------------------------
const perma = lots[0];
const permaSpot = standingPoint(perma);
await check(`a permalink lands you outside its plot (?plot=${perma.slug})`, async () => {
  await open(`plot=${perma.slug}`);
  const s = await call(() => ({
    pos: window.__player.pos.toArray().map((v) => +v.toFixed(2)),
    tagline: document.getElementById('tagline').textContent,
    outlink: document.getElementById('outlink').getAttribute('href'),
  }));
  return {
    ok: near([s.pos[0], s.pos[2]], [permaSpot.x, permaSpot.z], 0.5)
      && s.tagline.includes(perma.name) && s.outlink === `https://otra.city/s/${perma.slug}`,
    ...s, want: [+permaSpot.x.toFixed(2), +permaSpot.z.toFixed(2)],
  };
}, { picture: true });

if (vacant.length) {
  const v = vacant[Math.min(1, vacant.length - 1)];
  const spot = standingPoint(v);
  await check(`/lot/<id> lands you outside that lot, vacant included (${v.lot})`, async () => {
    await open(`lot=${v.lot}`);
    const s = await call(() => ({
      pos: window.__player.pos.toArray().map((v) => +v.toFixed(2)),
      tagline: document.getElementById('tagline').textContent,
    }));
    return {
      ok: near([s.pos[0], s.pos[2]], [spot.x, spot.z], 0.5) && s.tagline.includes(v.address) && /vacant/i.test(s.tagline) && s.tagline.includes(v.lot),
      ...s, want: [+spot.x.toFixed(2), +spot.z.toFixed(2)],
    };
  }, { picture: true });
}

// --- the front door -----------------------------------------------------------
// A bare "/" opens on the map; ?map=<lot id> is the same door with a card
// already open (and the only way the harness, which always passes params,
// can reach it). Enter must zoom the map away and leave the visitor on the
// pavement outside that lot, with the map gone and the HUD back.
{
  const door = lots[0];
  const doorSpot = standingPoint(door);
  await check(`the front door: the map opens on a building, Enter lands you outside it (${door.lot})`, async () => {
    await open(`map=${door.lot}`);
    const before = await call(() => ({
      map: !!document.getElementById('overview'),
      card: !!document.querySelector('#overview .ov-card.on'),
      enter: document.querySelector('#overview [data-enter]')?.dataset.enter || null,
    }));
    const after = await evx(`(async () => {
      window.__overview.enter(${JSON.stringify(door.lot)});
      const t0 = Date.now();
      while (document.getElementById('overview') && Date.now() - t0 < 8000) await new Promise((r) => setTimeout(r, 100));
      window.__city.step(150, 1 / 60);
      return { map: !!document.getElementById('overview'), pos: window.__player.pos.toArray().map((v) => +v.toFixed(2)),
        hud: !!document.getElementById('hud') && !document.getElementById('hud').hidden,
        cam: window.__city.camera.position.toArray().map((v) => +v.toFixed(1)) };
    })()`, 30000);
    return {
      ok: before.map && before.card && before.enter === door.lot && !after.map && after.hud
        && near([after.pos[0], after.pos[2]], [doorSpot.x, doorSpot.z], 0.5) && after.cam[1] < 8,
      before, after, want: [+doorSpot.x.toFixed(2), +doorSpot.z.toFixed(2)],
    };
  }, { picture: true });
}

await check('embed keeps the title and the movement hint, drops the housekeeping and the minimap', async () => {
  await open(`plot=${perma.slug}&embed=1`);
  const r = await call(() => { window.__city.step(30, 1 / 60); return { a: window.__city.audit(), pos: window.__player.pos.toArray() }; });
  const a = r.a;
  const outside = near([r.pos[0], r.pos[2]], [permaSpot.x, permaSpot.z], 0.6);
  return {
    ok: a.embed && a.hud && a.controls && /walk/i.test(a.controlsText) && !a.stats && !a.meta && !a.overflowX && !a.minimap
      && !!a.outlink && a.outlink.href === `https://otra.city/s/${perma.slug}` && a.tagline.startsWith(perma.name) && outside,
    badge: a.outlink && a.outlink.href, tagline: a.tagline, stats: a.stats, meta: a.meta, minimap: a.minimap,
    overflowX: a.overflowX, spawnedOutsideTheLot: outside,
  };
}, { picture: true });

// --- media (also proves the runner's Chrome decodes H.264) -----------------
const withScreen = lots.find((l) => (l.media?.screens || []).length > 0);
if (withScreen) {
  await check(`a video screen decodes and runs (${withScreen.slug})`, async () => {
    await open();
    await inFront(withScreen, 5.5);
    return call(async () => {
      // Decoding is real work on a software stack, so this waits on the clock
      // rather than on a frame count: stepping is what asks media.js to start
      // the nearest screens, but only wall time makes the video advance.
      const t0 = window.__media.state.screens.map((s) => s.t);
      const advanced = (st) => st.some((s, i) => s.playing && s.t > t0[i] + 0.01);
      const deadline = Date.now() + 25000;
      let st = window.__media.state.screens;
      while (Date.now() < deadline && !advanced(st)) {
        window.__city.step(10, 1 / 60);
        await new Promise((r) => setTimeout(r, 100));
        st = window.__media.state.screens;
      }
      return { ok: advanced(st), waitedMs: 25000 - (deadline - Date.now()), screens: st };
    });
  }, { picture: true });
} else {
  console.log('SKIP  no plot on the street declares a screen');
}

// --- the home page with scripts off -----------------------------------------
// What a crawler or an answer engine that runs no JavaScript gets from "/":
// a document, not a dark screen with a "loading…" panel — and a link to every
// plain page and to every road the plat affords (the road list is written by
// scripts/build-map.mjs, so a road the city grows is in it).
await check('without JavaScript, the home page is a document with a way to everything', async () => {
  await page.send('Emulation.setScriptExecutionDisabled', { value: true });
  try {
    await page.goto(`${origin}/`);
    const read = (roadIds) => {
      const el = document.getElementById('plain');
      const shown = (s) => { const e = document.querySelector(s); return !!e && getComputedStyle(e).display !== 'none'; };
      const hrefs = [...(el ? el.querySelectorAll('a') : [])].map((a) => a.getAttribute('href'));
      return {
        js: document.documentElement.classList.contains('js'),
        plain: shown('#plain'), hud: shown('#topbar'), canvas: !!document.querySelector('canvas'),
        h1: el?.querySelector('h1')?.textContent || '',
        missing: ['/directory', '/claim', '/about', '/map', ...roadIds.map((id) => `/road/${id}`)].filter((h) => !hrefs.includes(h)),
        overflowX: document.documentElement.scrollWidth > document.documentElement.clientWidth + 1,
      };
    };
    const desk = await call(read, Object.keys(plat.roads));
    await page.send('Emulation.setDeviceMetricsOverride', { width: 390, height: 844, deviceScaleFactor: 2, mobile: true });
    const phone = await call(read, Object.keys(plat.roads));
    await page.send('Emulation.setDeviceMetricsOverride', { width: 1280, height: 720, deviceScaleFactor: 1, mobile: false });
    return {
      ok: !desk.js && desk.plain && !desk.hud && !desk.canvas && /free directory of AI tools/i.test(desk.h1)
        && !desk.missing.length && !desk.overflowX && phone.plain && !phone.overflowX,
      h1: desk.h1, missing: desk.missing, hud: desk.hud, canvas: desk.canvas, overflowX: [desk.overflowX, phone.overflowX],
    };
  } finally {
    await page.send('Emulation.setScriptExecutionDisabled', { value: false });
  }
}, { picture: true });

// --- the plan page: the map's fixture ---------------------------------------
await check('the map page renders every lot and knows which are vacant', async () => {
  await page.goto(`${origin}/map.html?fence=1`);
  const r = await evx(`(async () => {
    const t0 = Date.now();
    while (!window.__map?.ready && Date.now() - t0 < 30000) await new Promise((r) => setTimeout(r, 100));
    const m = window.__map;
    return m ? { ready: true, lots: Object.keys(m.plat.lots).length, vacant: m.manifest.vacant.length, rows: document.querySelectorAll('#vacant tr').length } : { ready: false };
  })()`);
  return { ok: r.ready && r.lots === everyLot.length && r.vacant === vacant.length && r.rows === vacant.length, ...r };
}, { picture: true });

await check('the console stayed quiet for the whole walk', () =>
  ({ ok: consoleErrors.length === 0, errors: consoleErrors.slice(0, 8) }));

// ---------------------------------------------------------------------------
const failed = results.filter((r) => !r.ok);
writeFileSync(join(OUT, 'report.json'), JSON.stringify({
  city: { lots: lots.length, vacant: vacant.length, plat: everyLot.length, shops: shops.length, roads: roads.map((r) => r.name) },
  passed: results.length - failed.length, failed: failed.length, results, consoleErrors,
}, null, 1));

await page.close();
server.close();

console.log(`\n${results.length - failed.length}/${results.length} checks passed -> ${OUT}/report.json`);
if (failed.length) {
  console.log(`\nfailed:\n${failed.map((f) => `  - ${f.label}`).join('\n')}`);
  process.exit(1);
}
