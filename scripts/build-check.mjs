// The build check: building by hand on the shared lots, end to end
// (docs/agent-presence/design.md, "Building by hand"; server/blocks.mjs,
// js/shared-lot.js, js/hands.js).
//
// With bare sockets, the server's rules of nature:
//   * a page arriving gets the lots and the piles as they stand;
//   * you carry one block: a pile's block within reach picks up, one out of
//     reach doesn't, nor one another sits on, nor a second while carrying;
//   * a block goes on a lot's ground or against another block, never in the
//     air, never where someone stands; everyone is told, and anyone may pick
//     up anyone's block (nothing is protected), except one that others hang
//     from;
//   * what you carry is seen by those near; leaving with a block puts it
//     back on a pile; acting too fast is refused;
//   * every pick-up and put-down is kept, who and when, in an append-only
//     history; the lots survive a restart; GET /lots serves them read-only;
//   * everything is recorded (server/record.mjs): replaying the record that
//     GET /record serves rebuilds who is in the city, where each stands, the
//     names they wear and every block, before a restart and after it.
// And in the page, in headless Chrome:
//   * the lots and piles are drawn from the server; a click on a pile's
//     block within reach picks it up (the line says so, the block is in your
//     hands), and pointing at it first names it; a faint block shows where
//     it will go; a click on the lot's ground puts it down;
//   * a click on a block out of reach walks you within reach of it, beside
//     it and in sight, not on top of it; the line says so, the block is
//     outlined, and a click then picks it up. Carrying, the same for where it
//     would go, and a click on the faint block puts it there. A shift-click
//     is a walk, never a put (walk test 5, docs/agent-presence);
//   * a drag turns the camera a fixed angle per pixel and stops when you let
//     go; "Walk there" from the pile to the lot beside it walks straight;
//   * a block someone else puts down appears, and someone else carrying a
//     block is seen carrying it;
//   * a body steps up onto one block, not onto two, and the roundabout's
//     island is still a wall;
//   * marks on the pile and the lot; clicking the pile's walks you to it;
//     none for the lot you stand on.
// Logo blocks (Robin, 2026-12-18), with bare sockets: every shop's logo block
// is on the pavement outside it; anyone picks one up; it goes on a lot,
// never a pile, never another shop's spot; its shop puts out another ten
// minutes after one goes on a lot; the highest are listed, each shop once,
// first come first listed at a height; back on its own spot it goes back,
// and someone leaving with one takes it home. With the building itself on a
// stopped clock: the ten minutes, a second one carried home going into the
// shop, and a restart keeping what is due. In the page: logo blocks are
// drawn, and pointing at one names it and shows its shop's card.
//
//   node scripts/build-check.mjs [--port 8797]
import { spawn } from 'node:child_process';
import { mkdtempSync, readFileSync, readdirSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { WebSocket } from 'ws';
import { serve } from '../lib/static-server.mjs';
import { launchChrome } from '../lib/headless-chrome.mjs';
import { PILES, cellCentre, createBuilding, RESTOCK_MS } from '../server/blocks.mjs';
import { POS_MOVE_M } from '../server/record.mjs';
import { apply, emptyState } from '../lib/record.mjs';
import { H as LOT_H } from '../lib/shared-lot.mjs';
import { LOT_GRID } from '../public/js/lot-grid.mjs';

const argv = process.argv.slice(2);
const arg = (n, d) => { const i = argv.indexOf(`--${n}`); return i >= 0 && argv[i + 1] ? argv[i + 1] : d; };
const PORT = Number(arg('port', '8797'));
const HERE = new URL('..', import.meta.url).pathname;
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
const LOT_DIR = mkdtempSync(join(tmpdir(), 'otra-build-'));

const checks = [];
const check = (name, ok, detail = '') => {
  checks.push({ name, ok });
  console.log(`  ${ok ? 'PASS' : 'FAIL'}  ${name}${detail ? ` — ${detail}` : ''}`);
  return ok;
};

console.log(`build check — presence on :${PORT}\n`);
const manifest = JSON.parse(readFileSync(join(HERE, 'public', 'plots', 'index.json'), 'utf8'));
const lotPlace = (slug) => { const l = manifest.lots.find((q) => q.slug === slug); return { x: l.x, z: l.z, yaw: l.yaw || 0 }; };
const LOT1 = lotPlace('shared-lot-1');
const LOT2 = lotPlace('shared-lot-2');
const PILE1 = PILES.find((p) => p.id === 'pile-1');
const PILE2 = PILES.find((p) => p.id === 'pile-2');
const lotCell = (x, y, z) => cellCentre('lot', LOT1, x, y, z);

let srv = null;
let srvOut = '';
function startServer() {
  srv = spawn(process.execPath, [join(HERE, 'server', 'presence.mjs')], {
    env: { ...process.env, PORT: String(PORT), TALK_LOG_DIR: join(LOT_DIR, 'talk'), LOT_DIR, RECORD_DIR: join(LOT_DIR, 'record'),
      SITES_URL: join(HERE, 'public', 'plots', 'index.json') },
    stdio: ['ignore', 'pipe', 'pipe'] });
  srv.stdout.on('data', (b) => { srvOut += b; });
  srv.stderr.on('data', (b) => { srvOut += b; });
}
async function serverUp() {
  for (let i = 0; i < 80; i++) {
    const ok = await new Promise((res) => {
      const ws = new WebSocket(`ws://127.0.0.1:${PORT}`);
      ws.on('message', () => { ws.close(); res(true); });
      ws.on('error', () => res(false));
    });
    if (ok) return true;
    await wait(100);
  }
  return false;
}

// A visitor played by a socket: says where it stands ten times a second,
// keeps everything it is sent, and can pick up and put down.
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
  o.ready = async () => { for (let i = 0; i < 50 && !o.id; i++) await wait(50); await wait(250); };
  // pick up or put down, and wait for the answer (paced: the server allows
  // a few at once, then one every 400 ms)
  o.act = async (t, at, x, y, z) => {
    const before = o.got.length;
    o.ws.send(JSON.stringify({ t, at, x, y, z }));
    for (let i = 0; i < 60; i++) {
      const m = o.got.slice(before).find((q) => q.t === 'did' || q.t === 'undone');
      if (m) { await wait(420); return m; }
      await wait(25);
    }
    return { t: 'none' };
  };
  o.at = (x, z) => { o.p = [x, 0, z, 0]; return wait(250); };
  o.leave = () => { clearInterval(o.timer); o.ws.close(); };
  return o;
}
const pileTop = (snap, id) => snap.piles.find((p) => p.id === id).blocks;

let page = null;
let server = null;
const people = [];
try {
  startServer();
  check('the presence server starts with building', await serverUp(), srvOut.split('\n')[0]);

  // --- the server: rules of nature ------------------------------------------------
  const a = visitor([PILE1.x, 0, PILE1.z - 2.2, 0]);
  const b = visitor([PILE2.x, 0, PILE2.z + 2.2, Math.PI]);
  people.push(a, b);
  await a.ready();
  await b.ready();
  const snap = a.got.find((m) => m.t === 'blocks');
  check('a page arriving gets the lots, placed, and the piles, full',
    snap?.lots?.length === 2 && snap.lots.every((l) => l.place && l.blocks.length === 0) &&
    snap.piles.length === PILES.length && snap.piles.every((p) => p.blocks.length === 56) && snap.reach === 3,
    JSON.stringify({ lots: snap?.lots?.map((l) => [l.n, !!l.place, l.blocks.length]), piles: snap?.piles?.map((p) => p.blocks.length) }));

  // a block on the pile's street-side bottom row: nothing sits on it
  const colourAt = (pile, x, y, z) => pileTop(snap, pile).find(([px, py, pz]) => px === x && py === y && pz === z)?.[3];
  let r = await a.act('take', { pile: 'pile-1' }, 2, 0, 0);
  const aHolds = colourAt('pile-1', 2, 0, 0);
  check('within reach, a block from the pile is picked up and carried',
    r.t === 'did' && r.act === 'take' && r.c === aHolds && /picked up a .* block from the pile/.test(r.said), JSON.stringify(r));
  const toldB = b.got.find((m) => m.t === 'block' && m.changes.some((c) => c.at.pile === 'pile-1' && c.x === 2 && c.z === 0 && c.c === null));
  check('everyone is told a block was picked up', !!toldB);
  r = await a.act('take', { pile: 'pile-1' }, 3, 0, 0);
  check('one block at a time: hands full refuse a second', r.t === 'undone' && /hands are full/.test(r.why), r.why);
  r = await b.act('take', { pile: 'pile-1' }, 2, 1, 2);
  check('a block out of reach is not picked up', r.t === 'undone' && /out of reach/.test(r.why), r.why);
  r = await b.act('take', { pile: 'pile-2' }, 2, 0, 2);
  check('a block another sits on is not picked up', r.t === 'undone' && /sits on it/.test(r.why), r.why);

  // to the lot: the street edge, middle
  const edge = lotCell(10, 0, 19);
  await a.at(edge[0], edge[2] - 1.2);
  r = await a.act('put', { lot: 1 }, 10, 2, 19);
  check('a block is never put in the air', r.t === 'undone' && /hang in the air/.test(r.why), r.why);
  // 120 layers (60 m) since 2026-12-19: the top layer is in the grid, refused
  // here for some other reason; one above it is outside. Waits keep the pace.
  await new Promise((res) => setTimeout(res, 900));
  r = await a.act('put', { lot: 1 }, 10, 119, 19);
  const topWhy = r.why;
  r = await a.act('put', { lot: 1 }, 10, 120, 19);
  check('a lot is 120 layers high: layer 119 is in it, layer 120 is outside',
    !!topWhy && !/outside/.test(topWhy) && r.t === 'undone' && /outside Shared Lot 1/.test(r.why), `${topWhy} / ${r.why}`);
  await new Promise((res) => setTimeout(res, 900));
  r = await a.act('put', { lot: 1 }, 10, 0, 19);
  check('on the lot\'s ground within reach, the block goes down and the line says where',
    r.t === 'did' && r.c === null && /put a .* block on the ground, on Shared Lot 1/.test(r.said), r.said);
  const toldPut = b.got.find((m) => m.t === 'block' && m.changes.some((c) => c.at.lot === 1 && c.x === 10 && c.y === 0 && c.z === 19 && c.c === aHolds));
  check('everyone is told where it went', !!toldPut);

  // b fetches one and puts it on a's
  await b.at(PILE2.x, PILE2.z + 2.2);
  r = await b.act('take', { pile: 'pile-2' }, 2, 0, 5);
  const bHolds = r.c;
  await b.at(edge[0] + 0.6, edge[2] - 1.2);
  await wait(300);
  const seen = a.got.filter((m) => m.t === 'peers').flatMap((m) => m.peers).filter((q) => q[0] === b.id && q.length >= 4).at(-1);
  check('what someone carries is seen by those near', r.t === 'did' && seen?.[3] === bHolds, JSON.stringify(seen));
  r = await b.act('put', { lot: 1 }, 10, 1, 19);
  check('on another block, the line says on what', r.t === 'did' && /on a .* block, on Shared Lot 1/.test(r.said), r.said);
  // someone standing in a cell
  await a.at(PILE1.x, PILE1.z - 2.2);
  r = await a.act('take', { pile: 'pile-1' }, 2, 0, 0);   // taken already
  check('a cell with no block has nothing to pick up', r.t === 'undone' && /no block there/.test(r.why), r.why);
  r = await a.act('take', { pile: 'pile-1' }, 3, 0, 0);
  await a.at(edge[0], edge[2] - 1.2);
  const stand = lotCell(12, 0, 18);
  b.p = [stand[0], 0, stand[2], 0];
  await wait(300);
  r = await a.act('put', { lot: 1 }, 12, 0, 18);
  check('a block does not go where someone is standing', r.t === 'undone' && /someone is standing there/.test(r.why), r.why);
  await b.at(edge[0] + 0.6, edge[2] - 1.2);
  // a block hung against the side of the top one: the top one can't go
  r = await a.act('put', { lot: 1 }, 11, 1, 19);
  check('a block can go against the side of another, off the ground', r.t === 'did' && /against a .* block/.test(r.said), r.said);
  r = await b.act('take', { lot: 1 }, 10, 1, 19);
  check('a block others hang from is not picked up', r.t === 'undone' && /hanging/.test(r.why), r.why);
  r = await b.act('take', { lot: 1 }, 11, 1, 19);
  check('nothing is protected: anyone picks up anyone\'s block', r.t === 'did' && /from Shared Lot 1/.test(r.said), r.said);
  // too fast
  const burst = [];
  // within reach, in the air: each refused, the first few for hanging there
  for (let i = 0; i < 7; i++) b.ws.send(JSON.stringify({ t: 'put', at: { lot: 1 }, x: 10, y: 4, z: 19 }));
  await wait(400);
  burst.push(...b.got.filter((m) => m.t === 'undone').slice(-7).map((m) => m.why));
  check('acting too fast is refused', burst.some((w) => /too fast/.test(w)), burst.join(' | '));
  await wait(1800);
  // leaving with a block puts it back on a pile
  const bId = b.id;
  b.leave();
  people.splice(people.indexOf(b), 1);
  await wait(400);
  const back = a.got.find((m) => m.t === 'block' && m.by === bId && m.changes.some((c) => c.at.pile && c.c));
  check('someone who leaves carrying a block puts it back on a pile', !!back, JSON.stringify(back?.changes));

  // --- logo blocks ----------------------------------------------------------------
  const e = visitor([0, 0, 0, 0]);
  people.push(e);
  await e.ready();
  const shops = e.got.find((m) => m.t === 'blocks')?.shops || [];
  const listedShops = manifest.lots.length;
  check('a page arriving gets every shop\'s spot, each with its logo block on it',
    shops.length === listedShops && shops.every((sh) => sh.blocks.length === 1 && sh.blocks[0][3] === `@${sh.slug}`),
    `${shops.length} of ${listedShops} shops`);
  const [SA, SB, SC] = shops;
  const by = (sh) => { const q = cellCentre('shop', sh, 0, 0, 0); return e.at(q[0] + 1.2, q[2] + 0.8); };
  const onLot2 = cellCentre('lot', LOT2, 10, 0, 21);   // a metre off the street edge
  await by(SA);
  r = await e.act('take', { shop: SA.slug }, 0, 0, 0);
  check('anyone picks up a shop\'s logo block from the pavement outside it, and the line names the shop',
    r.t === 'did' && r.c === `@${SA.slug}` && r.said?.includes(`${SA.name} logo block from the pavement outside ${SA.name}`), r.said || r.why);
  await e.at(PILE2.x, PILE2.z + 2.2);
  r = await e.act('put', { pile: 'pile-2' }, 2, 0, 5);
  check('a logo block never goes on a pile', r.t === 'undone' && /not on a pile/.test(r.why), r.why);
  await by(SB);
  r = await e.act('put', { shop: SB.slug }, 0, 0, 0);
  check('nor on another shop\'s spot', r.t === 'undone' && r.why?.includes(`that spot is ${SB.name}'s`), r.why);
  await e.at(onLot2[0], onLot2[2]);
  let toldFrom = a.got.length;
  r = await e.act('put', { lot: 2 }, 10, 0, 19);
  check('a logo block goes on a lot like any block', r.t === 'did' && r.said?.includes(`${SA.name} logo block on the ground, on Shared Lot 2`), r.said || r.why);
  await wait(300);
  const toldTop = a.got.slice(toldFrom).find((m) => m.t === 'block' && m.highest);
  check('everyone is told the highest logo blocks when they change, and it is on the list',
    toldTop?.highest?.[0]?.slug === SA.slug && toldTop.highest[0].lot === 2 && toldTop.highest[0].y === 0 && toldTop.highest[0].m === 0.5,
    JSON.stringify(toldTop?.highest));
  check('...and the shops with the most logo blocks on the lots, with it',
    toldTop?.most?.[0]?.slug === SA.slug && toldTop.most[0].count === 1 && toldTop.most[0].lots.join() === '2' && toldTop.most[0].name === SA.name,
    JSON.stringify(toldTop?.most));
  let lotsNow = await (await fetch(`http://127.0.0.1:${PORT}/lots`)).json();
  const dueIn = Date.parse(lotsNow.shops.find((sh) => sh.slug === SA.slug).restock_at) - Date.now();
  check('a live logo placement announces the same respawn deadline as the snapshot',
    toldTop?.changes[0].restock_at === lotsNow.shops.find(sh => sh.slug === SA.slug).restock_at);
  check('its shop puts out another ten minutes later', dueIn > RESTOCK_MS - 60e3 && dueIn <= RESTOCK_MS, `${Math.round(dueIn / 1000)} s`);
  // B's on top of A's, then C's beside A's on the ground: B, then A (there first), then C
  await by(SB);
  await e.act('take', { shop: SB.slug }, 0, 0, 0);
  await e.at(onLot2[0], onLot2[2]);
  r = await e.act('put', { lot: 2 }, 10, 1, 19);
  check('a logo block goes on top of another', r.t === 'did' && r.said?.includes(`on ${/^[aeiou]/i.test(SA.name) ? 'an' : 'a'} ${SA.name} logo block`), r.said || r.why);
  await by(SC);
  await e.act('take', { shop: SC.slug }, 0, 0, 0);
  await e.at(onLot2[0], onLot2[2]);
  await e.act('put', { lot: 2 }, 11, 0, 19);
  lotsNow = await (await fetch(`http://127.0.0.1:${PORT}/lots`)).json();
  check('the highest are listed highest first, each shop once; at the same height, the one put there first',
    lotsNow.highest.map((h) => h.slug).join(' ') === [SB.slug, SA.slug, SC.slug].join(' ') && lotsNow.highest[0].m === 1,
    lotsNow.highest.map((h) => `${h.slug}@${h.y}`).join(' '));
  // B's back home: its spot is empty, so it goes back on it
  await e.act('take', { lot: 2 }, 10, 1, 19);
  await by(SB);
  toldFrom = a.got.length;
  r = await e.act('put', { shop: SB.slug }, 0, 0, 0);
  await wait(200);
  check('carried back to its own shop\'s empty spot, a logo block goes back on it, and everyone sees it there',
    r.t === 'did' && /back outside/.test(r.said) && a.got.slice(toldFrom).some((m) => m.t === 'block' && m.changes.some((ch) => ch.at.shop === SB.slug && ch.c === `@${SB.slug}`)),
    r.said || r.why);
  // A's off the lot, and away: it goes home
  await e.at(onLot2[0], onLot2[2]);
  await e.act('take', { lot: 2 }, 10, 0, 19);
  const eId = e.id;
  e.leave();
  people.splice(people.indexOf(e), 1);
  await wait(400);
  check('someone who leaves carrying a logo block takes it home',
    a.got.some((m) => m.t === 'block' && m.by === eId && m.changes.some((ch) => ch.at.shop === SA.slug && ch.c === `@${SA.slug}`)));

  // with the building itself, on a clock that only moves when told
  {
    const dir = mkdtempSync(join(tmpdir(), 'otra-logo-'));
    let t = Date.parse('2026-12-18T12:00:00Z');
    const bld = createBuilding({ dir, now: () => t, log: () => {} });
    bld.setPlaces(manifest.lots);
    const snapShop = (slug) => bld.snapshot().shops.find((sh) => sh.slug === slug);
    const sh = snapShop(SA.slug);
    const at = cellCentre('shop', sh, 0, 0, 0);
    const me = { id: 'x', placed: true, p: [at[0] + 1, 0, at[2] + 1, 0] };
    const lc = cellCentre('lot', LOT2, 5, 0, 19);
    bld.take(me, { at: { shop: SA.slug }, x: 0, y: 0, z: 0 });
    t += 1000; me.p = [lc[0], 0, lc[2] + 1.5, 0];
    bld.put(me, { at: { lot: 2 }, x: 5, y: 0, z: 19 }, [me]);
    t += RESTOCK_MS - 2000;
    const early = bld.restock().length;
    t += 3000;
    const due = bld.restock();
    check('ten minutes after a logo block goes on a lot, not before, its shop puts out another',
      early === 0 && due.length === 1 && due[0].at.shop === SA.slug && snapShop(SA.slug).blocks.length === 1, `${early} early, ${due.length} due`);
    t += 1000;
    bld.take(me, { at: { lot: 2 }, x: 5, y: 0, z: 19 });
    t += 1000; me.p = [at[0] + 1, 0, at[2] + 1, 0];
    const home = bld.put(me, { at: { shop: SA.slug }, x: 0, y: 0, z: 0 }, [me]);
    check('a second one carried home, with one out already, goes into the shop',
      home.ok && home.change === null && /back into/.test(home.said) && !me.hold && snapShop(SA.slug).blocks.length === 1, home.said || home.why);
    // gone with its carrier when the server stopped: the shop puts out another in its own time
    t += 1000;
    bld.take(me, { at: { shop: SA.slug }, x: 0, y: 0, z: 0 });
    bld.flush(); bld.stop();
    const again = createBuilding({ dir, now: () => t, log: () => {} });
    again.setPlaces(manifest.lots);
    const after = again.snapshot().shops.find((q) => q.slug === SA.slug);
    check('a logo block carried off when the server stopped: after the restart its shop puts out another in ten minutes',
      after.blocks.length === 0 && Date.parse(after.restock_at) - t === RESTOCK_MS, JSON.stringify(after));
    again.stop();
    rmSync(dir, { recursive: true, force: true });
  }
  // the most logo blocks on the lots: a shop that has put out two, and two
  // with one each, the earlier first; one carried off is not counted
  // the weekly challenge (lib/challenge.mjs), over weeks and a sleep
  {
    const dir = mkdtempSync(join(tmpdir(), 'otra-week-'));
    let t = Date.parse('2026-12-20T23:00:00Z');   // the last hour of a week
    const start = () => { const q = createBuilding({ dir, now: () => t, log: () => {} }); q.setPlaces(manifest.lots); return q; };
    let bld = start();
    const me = { id: 'x', placed: true, p: [0, 0, 0, 0] };
    const reach = (c) => { me.p = [c[0], Math.max(0, c[1] - 1), c[2] + 1.5, 0]; t += 1000; };
    const carry = (sh, x, y) => {
      reach(cellCentre('shop', bld.snapshot().shops.find((q) => q.slug === sh.slug), 0, 0, 0));
      const got = bld.take(me, { at: { shop: sh.slug }, x: 0, y: 0, z: 0 });
      reach(cellCentre('lot', LOT2, x, y, 19));
      const put = bld.put(me, { at: { lot: 2 }, x, y, z: 19 }, [me]);
      return got.ok && put.ok;
    };
    const ok = [carry(SA, 5, 0), carry(SB, 5, 1)];
    const w1 = bld.challenge();
    check('challenge: this week\'s logo blocks are ranked, highest first, and there is no winner before a week ends',
      ok.every(Boolean) && w1.standings.map((h) => h.slug).join() === `${SB.slug},${SA.slug}` && w1.ends === '2026-12-21T00:00:00.000Z' && !w1.winners.length, JSON.stringify([ok, w1]));
    t = Date.parse('2026-12-21T00:00:01Z');
    const w2 = bld.challenge();
    check('challenge: when the week ends the highest wins, and the next week starts level with the tower still up',
      w2.winners.length === 1 && w2.winners[0].winner.slug === SB.slug && w2.winners[0].ends === w2.starts && !w2.standings.length && bld.highest()[0].slug === SB.slug, JSON.stringify(w2));
    const low = carry(SC, 7, 0);
    check('challenge: a block put up this week leads it, below last week\'s',
      low && bld.challenge().standings.map((h) => h.slug).join() === SC.slug && bld.highest()[0].slug === SB.slug);
    // asleep over two week ends, then the first thing anyone does is take the leader down
    bld.flush(); bld.stop();
    t = Date.parse('2027-01-06T12:00:00Z');
    bld = start();
    reach(cellCentre('lot', LOT2, 7, 0, 19));
    const down = bld.take(me, { at: { lot: 2 }, x: 7, y: 0, z: 19 });
    const w4 = bld.challenge();
    check('challenge: weeks that end while the server sleeps are settled as they stood, a quiet week with no winner',
      down.ok && w4.winners.length === 3 && w4.winners[0].winner === null && w4.winners[1].winner?.slug === SC.slug && w4.winners[2].winner.slug === SB.slug &&
      w4.starts === '2027-01-04T00:00:00.000Z' && !w4.standings.length, JSON.stringify(w4));
    bld.flush(); bld.stop();
    bld = start();
    check('challenge: a restart keeps the winners and settles nothing twice', bld.challenge().winners.length === 3);
    bld.stop();
    rmSync(dir, { recursive: true, force: true });
  }

  {
    const dir = mkdtempSync(join(tmpdir(), 'otra-most-'));
    let t = Date.parse('2026-12-19T12:00:00Z');
    const bld = createBuilding({ dir, now: () => t, log: () => {} });
    bld.setPlaces(manifest.lots);
    const me = { id: 'm', placed: true, p: [0, 0, 0, 0] };
    const near = (q) => { me.p = [q[0] + 1, 0, q[2] + 1, 0]; };
    const putOn = (slug, x) => {
      near(cellCentre('shop', bld.snapshot().shops.find((sh) => sh.slug === slug), 0, 0, 0));
      bld.take(me, { at: { shop: slug }, x: 0, y: 0, z: 0 });
      t += 1000;
      const q = cellCentre('lot', LOT2, x, 0, 19);
      me.p = [q[0], 0, q[2] + 1.5, 0];
      return bld.put(me, { at: { lot: 2 }, x, y: 0, z: 19 }, [me]);
    };
    putOn(SA.slug, 2);
    t += RESTOCK_MS + 1000;
    bld.restock();
    putOn(SA.slug, 3);
    t += 5000;
    putOn(SB.slug, 4);
    t += 5000;
    const last = putOn(SC.slug, 5);
    const most = bld.most();
    check('the shops with the most logo blocks on the lots are listed most first; at the same count, the one there first',
      last.ok && most.map((m) => `${m.slug}:${m.count}`).join(' ') === `${SA.slug}:2 ${SB.slug}:1 ${SC.slug}:1` && most[0].lots.join() === '2',
      most.map((m) => `${m.slug}:${m.count}`).join(' '));
    t += 1000;
    const q = cellCentre('lot', LOT2, 2, 0, 19);
    me.p = [q[0], 0, q[2] + 1.5, 0];
    bld.take(me, { at: { lot: 2 }, x: 2, y: 0, z: 19 });
    const less = bld.most();
    check('...and a logo block carried off a lot is not counted',
      less.find((m) => m.slug === SA.slug)?.count === 1 && bld.snapshot().most.length === 3, less.map((m) => `${m.slug}:${m.count}`).join(' '));
    bld.stop();
    rmSync(dir, { recursive: true, force: true });
  }

  // the history, the state, the read-only view
  const days = readdirSync(join(LOT_DIR, 'history'));
  const lines = days.flatMap((f) => readFileSync(join(LOT_DIR, 'history', f), 'utf8').trim().split('\n')).map((l) => JSON.parse(l));
  const acts = lines.map((l) => l.act);
  check('every pick-up and put-down is kept, who and when, in the history',
    acts.filter((x) => x === 'take').length >= 4 && acts.filter((x) => x === 'put').length >= 3 && acts.includes('return') &&
    // puts land on Lot 1, on Lot 2 (the logo blocks above) or on a shop's spot
    lines.filter((l) => l.act === 'put').every((l) => l.who?.id && l.at && (l.where?.lot === 1 || l.where?.lot === 2 || l.where?.shop)),
    acts.filter((x) => x !== 'stock').join(',') + ` (+${acts.filter((x) => x === 'stock').length} stock)`);
  const viaHttp = await (await fetch(`http://127.0.0.1:${PORT}/lots`)).json();
  const lot1 = viaHttp.lots.find((l) => l.n === 1).blocks.map(([x, y, z]) => `${x},${y},${z}`).sort();
  check('GET /lots serves the lots as they stand', lot1.join(' ') === '10,0,19 10,1,19', lot1.join(' '));

  // --- the page -----------------------------------------------------------------
  let origin;
  ({ server, origin } = await serve(join(HERE, 'public')));
  page = await launchChrome({
    width: 1280, height: 720,
    args: ['--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE 127.0.0.1, EXCLUDE localhost'],
  });
  const evx = (expr, ms = 60000) => page.evaluate(expr, { timeoutMs: ms });
  const call = (fn, x) => evx(`(${String(fn)})(${JSON.stringify(x === undefined ? null : x)})`);
  await page.goto(`${origin}/?ws=ws://127.0.0.1:${PORT}&headless=1&marks=1`);
  await evx(`(async () => {
    const t0 = Date.now();
    while (!document.getElementById('stats')?.dataset.load && Date.now() - t0 < 90000) await new Promise((r) => setTimeout(r, 150));
  })()`, 120000);
  // Put the visitor somewhere and the camera behind them, by hand (as
  // scripts/talk-check.mjs does): the clock stopped, the page moves only when
  // this script steps it.
  // (`up`: how far above their head the camera is; 1.6 m is looking down on
  // the lot, a little over 0 is eye level)
  const place = (x, z, yaw, up = 1.6) => call((q) => {
    const p = window.__player, c = window.__city;
    p.pos.set(q.x, p.pos.y, q.z);
    p.vel.set(0, 0, 0);
    p.stopWalk('cancelled');
    p.yaw = q.yaw;
    p.avatar.group.rotation.y = q.yaw;
    const ty = p.pos.y + 1.15;
    p.followPos.set(q.x, ty, q.z);
    c.controls.target.set(q.x, ty, q.z);
    c.camera.position.set(q.x - Math.sin(q.yaw) * 4.2, ty + q.up, q.z - Math.cos(q.yaw) * 4.2);
    c.controls.update();
    p.aimCamera();
    c.step(20, 1 / 60, false);
    c.step(1, 1 / 60, true);
    return p.pos.y;
  }, { x, z, yaw, up });
  // the way the camera looks, as a heading
  const heading = async () => (await call(() => {
    const d = window.__city.camera.getWorldDirection(window.__player.pos.clone());
    return { h: Math.atan2(d.x, d.z), d: [d.x, d.y, d.z] };
  })).h;
  const turnOf = (a, b) => Math.abs(Math.atan2(Math.sin(b - a), Math.cos(b - a)));
  // The mouse moved to (x, y) by the browser, as an agent's browser tool
  // moves it, with the clock stopped (no frame drawn): the line, read every
  // 10 ms for up to `ms`, and how long after the page had the move it said
  // `want` (or changed). (With no frames, the browser itself may hold a move
  // a few hundred ms before the page has it: not the page's time.)
  const mouseTo = async (q, want = null, ms = 1000) => {
    await call(() => {
      window.__lineWas = window.__hands.line;
      window.__movedAt = null;
      if (!window.__movesHeard) {
        window.__movesHeard = true;
        const heard = () => { window.__movedAt ??= performance.now(); };
        addEventListener('pointerrawupdate', heard, true);
        addEventListener('pointermove', heard, true);
      }
    });
    await page.send('Input.dispatchMouseEvent', { type: 'mouseMoved', x: Math.round(q.x), y: Math.round(q.y), button: 'none' });
    return call(async (w) => {
      const t0 = Date.now();
      while (Date.now() - t0 < w.ms) {
        const line = window.__hands.line;
        if (w.want ? new RegExp(w.want).test(line) : line !== window.__lineWas) {
          return { line, ms: window.__movedAt == null ? null : Math.round(performance.now() - window.__movedAt) };
        }
        await new Promise((r) => setTimeout(r, 10));
      }
      return { line: window.__hands.line, ms: null, heard: window.__movedAt != null };
    }, { want: want && want.source, ms });
  };
  // a point in the world, on screen
  const onScreen = (w) => call((q) => {
    const v = window.__player.pos.clone().set(q[0], q[1], q[2]).project(window.__city.camera);
    return { x: (v.x + 1) / 2 * innerWidth, y: (1 - v.y) / 2 * innerHeight, z: v.z };
  }, w);
  // a press and release on the city, as a mouse would: the page's own
  // click-to-walk handler decides what it is (index.html)
  const clickAt = (s) => call(async (q) => {
    const el = window.__city.renderer.domElement;
    const ev = (type) => new PointerEvent(type, { clientX: q.x, clientY: q.y, button: 0, pointerId: 1, pointerType: 'mouse', bubbles: true });
    el.dispatchEvent(ev('pointerdown'));
    el.dispatchEvent(ev('pointerup'));
    for (let i = 0; i < 10; i++) { window.__city.step(1, 1 / 60, false); await new Promise((r) => setTimeout(r, 60)); }
    return { holding: window.__presence.holding, line: window.__hands.line, goal: !!window.__player.goal };
  }, s);
  const ready = await call(async () => {
    window.__city.pause();
    if (window.__city.controls.enableDamping) throw new Error('the camera eases after a drag (enableDamping is on)');
    for (const v of window.__city.venues.state()) window.__city.venues.forceTier(v.id, 0);
    const t0 = Date.now();
    while (!window.__presence.connected && Date.now() - t0 < 10000) await new Promise((r) => setTimeout(r, 100));
    while (window.__lots.things.length < 4 && Date.now() - t0 < 15000) await new Promise((r) => setTimeout(r, 100));
    return { things: window.__lots.things.map((t) => [t.kind, t.blocks.size]),
      meshes: window.__lots.group.children.map((m) => m.name) };
  });
  check('the page draws the lots and the piles from the server',
    ready.things.filter(([k]) => k === 'pile').length === PILES.length && ready.things.some(([k, n]) => k === 'lot' && n === 2) &&
    ready.meshes.includes('shared_lot_blocks'), JSON.stringify(ready));

  // Replay ranking updates in an isolated pair of lots. No network writes.
  const records = await call(async () => {
    const { createSharedLots } = await import('/js/shared-lot.js');
    const { blockConfetti } = await import('/js/block-confetti.js');
    const scene = new window.__city.scene.constructor();
    const events = {};
    const lots = createSharedLots(scene, { live: { on: (type, fn) => { events[type] = fn; } } });
    const effect = blockConfetti(scene);
    const bursts = [];
    lots.onRecord(point => { bursts.push(point.toArray()); effect.burst(point); });
    const rank = slug => [{ slug }];
    events.blocks({ lots: [
      { n: 1, place: { x: 0, z: 0 }, blocks: [[0, 3, 0, 'R']] },
      { n: 2, place: { x: 10, z: 20, yaw: Math.PI }, blocks: [] },
    ], highest: rank('a'), most: rank('a') });
    const put = (x, y, c, ranks = {}) => {
      events.block({ by: 'builder', changes: [{ at: { lot: 2 }, x, y, z: 0, c }], ...ranks });
      return bursts.length;
    };
    const counts = [bursts.length, put(0, 3, 'R'), put(0, 4, 'W'), put(1, 0, '@b', { highest: rank('b') }),
      put(2, 0, '@b', { most: rank('b') }), put(3, 0, '@b', { most: rank('b') }),
      put(0, 5, '@c', { most: rank('c'), highest: rank('c') }), put(0, 5, null, { highest: rank('b') })];
    const mesh = scene.getObjectByName('block_confetti');
    effect.update(0.2);
    const active = mesh?.visible && mesh.count > 0 && mesh.instanceMatrix.array.every(Number.isFinite);
    effect.update(2);
    return { counts, origin: bursts[0], animated: matchMedia('(prefers-reduced-motion: reduce)').matches
      ? !mesh : active && !mesh.visible && mesh.count === 0 };
  });
  check('one burst per new world height or logo leader, none for ties, snapshots, holds or removals',
    records.counts.join() === '0,0,1,2,3,3,4,4', JSON.stringify(records));
  check('confetti starts on the rotated block, animates and clears',
    records.animated && records.origin?.every((v, i) => Math.abs(v - [14.75, 2.25, 24.75][i]) < 0.001));

  const respawns = await call(async () => {
    const { createSharedLots } = await import('/js/shared-lot.js');
    const lots = createSharedLots(new window.__city.scene.constructor());
    const badges = lots.group.getObjectByName('logo_respawns').children;
    const shop = { shop: 'test' }, lot = { lot: 1 };
    const snapshot = restock_at => lots.set({ lots: [{ n: 1, place: { x: 10, z: 10 }, blocks: [] }],
      shops: [{ slug: 'test', x: 2, z: 3, blocks: [], restock_at }] });
    const change = (at, c) => lots.apply([{ at, x: 0, y: 0, z: 0, c }]);
    snapshot(null);
    const counts = [badges.length];
    const now = Date.now();
    const deadline = new Date(now + 60000).toISOString();
    snapshot(deadline);
    counts.push(badges.length);
    const badge = badges[0];
    const camera = { position: badge.position.clone() };
    const playerPos = badge.position.clone();
    playerPos.x += 3.4;
    playerPos.z += 1.25;
    camera.position.copy(playerPos);
    camera.position.z += 10;
    lots.updateRespawns(playerPos, camera, 0, now);
    const frame = badge.userData.frame;
    const seconds = [badge.userData.seconds];
    lots.updateRespawns(playerPos, camera, 0.5, now + 500);
    const animation = (frame === badge.userData.frame) === matchMedia('(prefers-reduced-motion: reduce)').matches;
    for (const elapsed of [999, 1000, 59000, 60000, 76000]) {
      lots.updateRespawns(playerPos, camera, 1, now + elapsed);
      seconds.push(badge.userData.seconds);
    }
    const near = badge.visible && badge.scale.x > 1.8 && badge.position.x === 2 && badge.position.z === 3 && !lots.colliders.includes(badge);
    playerPos.set(2, 0.3, 5);
    camera.position.set(2, 2.5, 10);
    lots.updateRespawns(playerPos, camera, 0.75);
    const aboveHead = badge.position.y > 1.9;
    playerPos.z += 20;
    lots.updateRespawns(playerPos, camera, 1);
    change(shop, '@test');
    counts.push(badges.length);
    change(shop, null);
    counts.push(badges.length);
    lots.apply([{ at: lot, x: 0, y: 0, z: 0, c: '@test', restock_at: deadline }]);
    counts.push(badges.length);
    lots.apply([{ at: lot, x: 1, y: 0, z: 0, c: '@test' }]);
    const retained = badges[0].userData.due === now + 60000;
    change(lot, null);
    counts.push(badges.length);
    change(shop, '@test');
    counts.push(badges.length);
    return { counts, animation, near, aboveHead, far: badge.visible, seconds, retained };
  });
  check('respawn countdown follows wall time, stays at zero until restock and survives repeat placements',
    respawns.seconds.join() === '60,60,59,1,0,0' && respawns.retained, JSON.stringify(respawns));
  check('only shops waiting for a respawn show a nearby loading badge until restock or return',
    respawns.counts.join() === '0,1,0,0,1,1,0' && respawns.animation && respawns.near && respawns.aboveHead && !respawns.far, JSON.stringify(respawns));

  // pick up from pile 1, from in front of it
  await place(PILE1.x, PILE1.z - 2.4, 0);
  const face = cellCentre('pile', PILE1, 1, 0, 0);
  let s = await onScreen([face[0], face[1], face[2] - 0.26]);
  // pointing at it names it: colours are hard to tell apart at night
  const named = await call(async (q) => {
    window.__hands.hover(q.x, q.y);
    window.__city.step(8, 1 / 60, false);
    await new Promise((r) => setTimeout(r, 150));
    window.__hands.update();
    return window.__hands.line;
  }, s);
  check('pointing at a block names it, and says a click picks it up', /^a [\w ]+ block: click to pick it up$/.test(named), named);
  let got = await clickAt(s);
  check('a click on a pile\'s block within reach picks it up, and the line says so',
    !!got.holding && /picked up a .* block from the pile/.test(got.line) && !got.goal, JSON.stringify(got));
  // what is drawn (the carried block, the faint block) is brought up to date
  // on drawn frames; these steps don't draw, so the check asks for it
  const carried = await call(() => { window.__hands.update(); return !!window.__player.avatar.group.getObjectByName('carried_block'); });
  check('the block you carry is in your hands', carried);

  const zoom = await call(() => {
    const p = window.__player, city = window.__city, el = city.controls.domElement;
    const wheel = (deltaY) => {
      el.dispatchEvent(new WheelEvent('wheel', { deltaY, cancelable: true }));
      city.step(1, 1 / 60, false);
      window.__hands.update();
    };
    const block = p.avatar.group.getObjectByName('carried_block');
    for (let i = 0; i < 80 && !p.firstPerson; i++) wheel(-100);
    const slot = document.querySelector('#hands.inventory .swatch');
    const inside = p.firstPerson && !p.avatar.group.visible && block?.userData.c === window.__presence.holding &&
      slot?.getBoundingClientRect().width >= 32 && slot.getAttribute('aria-label').startsWith('Holding ');
    wheel(1);
    const outside = !p.firstPerson && p.avatar.group.visible && block?.visible &&
      block.parent === p.avatar.group && !document.querySelector('#hands.inventory');
    return { inside, outside };
  });
  check('minimum zoom shows only the inventory for your block, zooming out restores it', zoom.inside && zoom.outside, JSON.stringify(zoom));

  // to the lot's street edge, aim at the ground, put it down (the third row
  // in: from the pavement, its raised edge hides the first row's ground)
  const spot = lotCell(6, 0, 17);
  await place(spot[0], spot[2] - 2.6, 0);
  s = await onScreen([spot[0], 0.02, spot[2]]);
  const aimed = await call(async (q) => {
    await new Promise((r) => setTimeout(r, 300));   // a moment after picking up, as anyone takes
    window.__hands.hover(q.x, q.y);
    window.__city.step(8, 1 / 60, false);
    await new Promise((r) => setTimeout(r, 150));
    window.__hands.update();
    return { at: window.__hands.aiming, line: window.__hands.line };
  }, s);
  const aim = aimed.at;
  check('a faint block shows where the one you carry will go',
    !!aim && Math.abs(aim.x - spot[0]) < 0.01 && Math.abs(aim.z - spot[2]) < 0.01 && Math.abs(aim.y - 0.25) < 0.01, JSON.stringify(aim));
  // and the line says what it would rest on, and which cell (the Christmas
  // tree run: a plan in cells, and no telling which cell a click meant)
  check('carrying, the line says where the block would go: on what, and which cell',
    /^click to put the [\w ]+ block on the ground \(Shared Lot 1, x 6, y 0, z 17\)$/.test(aimed.line), aimed.line);
  // ...and says it in the pointer's own event, not at the next frame: the
  // third tree run's pane drew 2 frames a second, and the line answered a
  // pointer move 1-2 s late. Here the city's loop is paused, so no frame
  // runs at all: the line answers from the pointer's event or not at all
  // (before, it never did). The time it took is shown, not judged: on a busy
  // machine this page's timers run late too.
  const cellIn = (line) => { const m = /x (\d+), y (\d+), z (\d+)\)/.exec(line || ''); return m ? m.slice(1).map(Number) : null; };
  const groundAt = (x, z) => { const c = lotCell(x, 0, z); return [c[0], 0.02, c[2]]; };
  const away = await onScreen(groundAt(3, 18));
  const moved = await mouseTo(away, /x 3, y 0, z 18\)/, 2000);
  check('pointing answers in the pointer\'s own event, with no frame drawn', moved.ms !== null, JSON.stringify(moved));
  // Carrying, a pointer moved up the lot from the street reads every cell
  // in turn. The faint block used to hold on to the pointer, and hid the
  // cells behind it: the tree run read z 17, then z 13, never 14 to 16.
  // A pointer move, then a frame's worth of the page (its update, and the
  // faint block moved where the draw would move it), every 6 px.
  const edgeRow = await onScreen(groundAt(3, 19)), backRow = await onScreen(groundAt(3, 12));
  const read = await call(async (q) => {
    const h = window.__hands, out = [];
    for (let y = q.a.y + 8; y >= q.b.y - 8; y -= 6) {
      h.hover(q.a.x + (q.b.x - q.a.x) * (q.a.y - y) / (q.a.y - q.b.y), y);
      await new Promise((r) => setTimeout(r, 110));
      h.update();
      window.__city.scene.updateMatrixWorld();
      const m = /x (\d+), y (\d+), z (\d+)\)/.exec(h.line);
      if (m && m[1] === '3' && m[2] === '0' && out[out.length - 1] !== +m[3]) out.push(+m[3]);
    }
    return out;
  }, { a: edgeRow, b: backRow });
  const every = read.length > 1 && read.every((z, i) => i === 0 || z === read[i - 1] - 1);
  check('carrying, a pointer moved up the lot from the street reads every cell in turn',
    every && read[0] >= 17 && read[read.length - 1] <= 12, read.join(' '));
  // The OS cursor stays off centre. Only the reticle points at this cell.
  const mouseButton = async (button) => {
    for (const type of ['mousePressed', 'mouseReleased']) {
      await page.send('Input.dispatchMouseEvent', { type, x: 820, y: 342, button, clickCount: 1 });
    }
  };
  await call(() => {
    const p = window.__player;
    p.camWant = p.camRigLast = 0.7;
    p.setFirstPerson(true);
    p.eyeRig();
    window.__city.step(1, 1 / 60, false);
  });
  await mouseButton('left');
  const locked = await call(async () => {
    for (let i = 0; i < 40 && !document.pointerLockElement; i++) await new Promise(r => setTimeout(r, 25));
    const rect = document.querySelector('#crosshair').getBoundingClientRect();
    return !!document.pointerLockElement && !!window.__presence.holding && !window.__player.goal &&
      rect.x + rect.width / 2 === innerWidth / 2 && rect.y + rect.height / 2 === innerHeight / 2;
  });
  check('first click captures without placing, crosshair is centred', locked);
  const aimAt = (point) => call((q) => {
    const p = window.__player;
    const before = p.camDir.clone();
    document.dispatchEvent(new MouseEvent('mousemove', { movementX: 50, movementY: 20 }));
    const turned = before.distanceTo(p.camDir) > 0.05;
    p.camDir.copy(p.camera.position).sub(p.pos.clone().fromArray(q)).normalize();
    p.eyeRig();
    p.camera.updateMatrixWorld();
    return turned;
  }, point);
  const groundPoint = [spot[0], 0, spot[2]];
  check('mouse motion turns the view without a held button', await aimAt(groundPoint));
  const build = async (button) => {
    await mouseButton(button);
    await wait(650);
    return call(() => {
      window.__city.step(4, 1 / 60, false);
      window.__hands.update();
      return { holding: window.__presence.holding, line: window.__hands.line,
        fp: window.__player.firstPerson, locked: !!document.pointerLockElement,
        placed: window.__lots.has({ lot: 1 }, 6, 0, 17) };
    });
  };
  got = await build('right');
  check('right click places at the crosshair and keeps first person captured',
    got.fp && got.locked && !got.holding && got.placed && /put a .* block on the ground/.test(got.line), JSON.stringify(got));
  check('and the line says the cell it landed in', /, on Shared Lot 1, at x 6, y 0, z 17$/.test(got.line), got.line);
  await aimAt(spot);
  got = await build('left');
  check('pick up without losing capture', got.fp && got.locked && got.holding && !got.placed, JSON.stringify(got));
  await aimAt(groundPoint);
  got = await build('left');
  check('place again without losing capture', got.fp && got.locked && !got.holding && got.placed, JSON.stringify(got));
  await call(() => {
    window.__city.controls.domElement.dispatchEvent(new WheelEvent('wheel', { deltaY: 100, cancelable: true }));
    window.__city.step(1, 1 / 60, false);
  });
  await wait(100);
  check('zoom out releases the mouse', await call(() => !window.__player.firstPerson && !document.pointerLockElement));

  // Out of reach: a click on a block walks you within reach of it, a step short
  // and to one side, never up on top of it (walk test 5). The top of the two
  // the sockets built, from 5.5 m off and 5 m to the side, the camera looking
  // straight into the lot, as after "Walk there".
  await place(spot[0] + 3, spot[2] - 5.5, 0);
  const top = lotCell(10, 1, 19), under = lotCell(10, 0, 19);
  s = await onScreen([top[0], top[1] + 0.26, top[2]]);
  const looked = await heading();
  got = await clickAt(s);
  let far = await call(() => window.__hands.reaching);
  check('a click on a block out of reach walks you closer, and the line says so',
    !got.holding && got.goal && /walking closer to the [\w ]+ block/.test(got.line) && far?.act === 'take', JSON.stringify({ got, far }));
  // walk until the walk is over; then where you stand, what the line says,
  // what is outlined, and whether your own figure hides it from the camera
  const arrive = (q) => call(async (q) => {
    const p = window.__player, c = window.__city;
    for (let i = 0; i < 80 && p.goal; i++) { c.step(10, 1 / 60, false); await new Promise((r) => setTimeout(r, 15)); }
    c.step(10, 1 / 60, false);
    await new Promise((r) => setTimeout(r, 150));
    window.__hands.update();
    c.step(1, 1 / 60, true);
    const h = [p.pos.x, p.pos.y + 1.2, p.pos.z];
    let d2 = 0;
    for (const i of [0, 1, 2]) { const e = Math.max(0, Math.abs(h[i] - q[i]) - 0.25); d2 += e * e; }
    const cam = c.camera.position;
    const dir = cam.clone().set(q[0], q[1], q[2]).sub(cam);
    const dist = dir.length();
    p.ray.set(cam, dir.normalize());
    const far0 = p.ray.far;
    p.ray.far = dist;
    const hidden = p.ray.intersectObject(p.avatar.group, true).length > 0;
    p.ray.far = far0;
    return { walk: p.lastWalk, goal: !!p.goal, y: +p.pos.y.toFixed(2), reach: +Math.sqrt(d2).toFixed(2), hidden,
      line: window.__hands.line, aim: window.__hands.aiming };
  }, q);
  let r5 = await arrive(top);
  const on = (a, q) => !!a && Math.hypot(a.x - q[0], a.y - q[1], a.z - q[2]) < 0.01;
  check('it ends within reach of it, beside it and in sight, not on top of it',
    !r5.goal && r5.y < 0.4 && r5.reach <= 3 && !r5.hidden, JSON.stringify(r5));
  check('then the line says it is close enough, and the block is outlined',
    /close enough: click the outlined [\w ]+ block \(Shared Lot 1, x 10, y 1, z 19\) to pick it up$/.test(r5.line) && on(r5.aim, top), JSON.stringify(r5));
  // The camera looks the way it looked when you clicked: the picture you
  // clicked in, nearer. The third tree run's walks turned it the way the
  // body came, along the tree's row, away from the front it was clicked from.
  const after = await heading();
  check('and the camera still looks the way it did when you clicked',
    turnOf(looked, after) < 0.05, `turned ${(turnOf(looked, after) * 180 / Math.PI).toFixed(1)} degrees (${looked} -> ${after})`);
  // Pointing somewhere new says what a click there would do, not what you
  // walked to: the tree run's agent pointed at a block it couldn't pick up
  // and read "close enough" about another.
  // (a point where it shows: on the city's canvas, not under the say box,
  // and not behind the lot's raised edge)
  const underAt = await call((q) => {
    const v = window.__player.pos.clone(), el = window.__city.renderer.domElement;
    for (let dy = 0.22; dy >= -0.22; dy -= 0.04) {
      for (const dx of [0, -0.12, 0.12, -0.2, 0.2]) {
        v.set(q[0] + dx, q[1] + dy, q[2] - 0.26).project(window.__city.camera);
        const x = (v.x + 1) / 2 * innerWidth, y = (1 - v.y) / 2 * innerHeight;
        const t = window.__hands.targetAt(x, y);
        if (document.elementFromPoint(x, y) === el && t?.act === 'take' && t.x === 10 && t.y === 0 && t.z === 19) return { x, y };
      }
    }
    return null;
  }, under);
  const below = underAt ? await mouseTo(underAt, /x 10, y 0, z 19/) : { line: 'no point on its face shows' };
  check('then pointing at another block says what a click there would do',
    /^a [\w ]+ block \(Shared Lot 1, x 10, y 0, z 19\), with another on top of it$/.test(below.line), JSON.stringify(below));
  s = await onScreen([top[0], top[1] + 0.26, top[2]]);
  got = await clickAt(s);
  check('and a click on it now picks it up', !!got.holding && /picked up a [\w ]+ block/.test(got.line), JSON.stringify(got));

  // Carrying, a shift-click on the lot's ground within reach is a walk, not a
  // put: the way to step about on a lot with a block in your hands.
  const ground = await call(() => {
    const p = window.__player, c = window.__city, h = window.__hands;
    for (let x = 0; x < 20; x++) for (let z = 12; z < 20; z++) {
      const lx = -4.75 + x / 2, lz = -4.75 + z / 2;
      const w = { x: -48 - lx, z: 11.5 - lz };
      if (Math.hypot(w.x - p.pos.x, w.z - p.pos.z) < 1.2) continue;
      const v = p.pos.clone().set(w.x, 0.02, w.z).project(c.camera);
      const sx = (v.x + 1) / 2 * innerWidth, sy = (1 - v.y) / 2 * innerHeight;
      const t = h.targetAt(sx, sy);
      if (t?.act === 'put' && t.near && t.x === x && t.y === 0 && t.z === z) return { x: sx, y: sy, cell: [x, 0, z] };
    }
    return null;
  });
  const stepped = ground && await call(async (q) => {
    const el = window.__city.renderer.domElement;
    const ev = (type) => new PointerEvent(type, { clientX: q.x, clientY: q.y, button: 0, pointerId: 1, pointerType: 'mouse', shiftKey: true, bubbles: true });
    el.dispatchEvent(ev('pointerdown'));
    el.dispatchEvent(ev('pointerup'));
    const p = window.__player;
    const walking = !!p.goal;
    for (let i = 0; i < 40 && p.goal; i++) { window.__city.step(10, 1 / 60, false); await new Promise((r) => setTimeout(r, 15)); }
    return { walking, holding: window.__presence.holding, put: window.__lots.has({ lot: 1 }, ...q.cell) };
  }, ground);
  check('carrying, a shift-click on the lot\'s ground within reach is a walk, not a put',
    !!stepped?.walking && !!stepped.holding && !stepped.put, JSON.stringify({ ground, stepped }));

  // ...and the same reach from too far for where the block would go: back on
  // top of the one it came off, then a click on the faint block puts it there
  await place(spot[0], spot[2] - 5.5, 0);
  s = await onScreen([under[0], under[1] + 0.26, under[2]]);
  got = await clickAt(s);
  far = await call(() => window.__hands.reaching);
  check('carrying, a click from too far where the block would go walks you closer',
    !!got.holding && got.goal && /walking closer to where the [\w ]+ block would go/.test(got.line) && far?.act === 'put', JSON.stringify({ got, far }));
  r5 = await arrive(top);
  check('then the faint block shows there, in sight, and the line says to click it',
    !r5.goal && on(r5.aim, top) && !r5.hidden && /close enough: click the faint block .*\(Shared Lot 1, x 10, y 1, z 19\)$/.test(r5.line), JSON.stringify(r5));
  s = await onScreen(top);
  const onTop = await call(async (q) => {
    window.__hands.hover(q.x, q.y);
    window.__city.step(8, 1 / 60, false);
    await new Promise((r) => setTimeout(r, 150));
    window.__hands.update();
    return window.__hands.line;
  }, s);
  check('pointing at the faint block, the line says it goes on top of the block below, in which cell',
    /^click to put the [\w ]+ block on top of a [\w ]+ block \(Shared Lot 1, x 10, y 1, z 19\)$/.test(onTop), onTop);
  got = await clickAt(s);
  const putBack = await call(() => window.__lots.has({ lot: 1 }, 10, 1, 19));
  check('and a click on the faint block puts it there', !got.holding && putBack && /put a [\w ]+ block on a [\w ]+ block, on Shared Lot 1, at x 10, y 1, z 19$/.test(got.line), JSON.stringify(got));

  // A drag turns the camera as far as the pointer moved and stops when you
  // let go: no easing on after, so a picture taken just after is the view
  // (walk test 5 read one 130 px drag as 45 degrees, another as 180).
  await place(spot[0], spot[2] - 4, 0);
  const azimuth = () => call(() => { const d = window.__player.camDir; return Math.atan2(d.x, d.z); });
  const a0 = await azimuth();
  const mouse = (type, x, y) => page.send('Input.dispatchMouseEvent', { type, x, y, button: 'left', buttons: type === 'mouseReleased' ? 0 : 1, clickCount: 1 });
  await mouse('mousePressed', 500, 360);
  for (const x of [530, 560, 590, 600, 630]) await mouse('mouseMoved', x, 360);
  await mouse('mouseReleased', 630, 360);
  await call(() => window.__city.step(1, 1 / 60, false));
  const a1 = await azimuth();
  await call(() => window.__city.step(60, 1 / 60, false));
  const a2 = await azimuth();
  const turn = (a, b) => Math.abs(Math.atan2(Math.sin(b - a), Math.cos(b - a)));
  const want = 2 * Math.PI * 130 / 720;
  check('a drag turns the camera a fixed angle per pixel, and it stops when you let go',
    Math.abs(turn(a0, a1) - want) < 0.03 && turn(a1, a2) < 0.002,
    JSON.stringify({ wantDeg: +(want * 180 / Math.PI).toFixed(1), gotDeg: +(turn(a0, a1) * 180 / Math.PI).toFixed(1), afterDeg: +(turn(a1, a2) * 180 / Math.PI).toFixed(2) }));

  // someone else builds, and carries
  const one = spot, two = lotCell(9, 0, 18);
  const c = visitor([two[0] + 1.0, 0, two[2] - 1.4, 0]);
  people.push(c);
  await c.ready();
  await c.at(PILE2.x, PILE2.z + 2.2);
  r = await c.act('take', { pile: 'pile-2' }, 1, 0, 5);
  await c.at(two[0] + 1.0, two[2] - 1.4);
  const seesCarry = await call(async (q) => {
    const t0 = performance.now();
    while (performance.now() - t0 < 2000) {
      window.__city.step(1, 1 / 60, false);
      window.__hands.update();
      const g = window.__presence.avatarOf(q);
      if (g?.getObjectByName('carried_block')?.visible) {
        window.__player.setFirstPerson(true);
        window.__hands.update();
        const visible = g.visible && g.getObjectByName('carried_block').visible && !document.querySelector('#hands.inventory');
        window.__player.setFirstPerson(false);
        return visible;
      }
      await new Promise((r) => setTimeout(r, 60));
    }
    return false;
  }, c.id);
  check('someone else carrying a block is seen carrying it', r.t === 'did' && seesCarry);
  r = await c.act('put', { lot: 1 }, 9, 0, 18);
  const appears = await call(async () => {
    const t0 = performance.now();
    while (performance.now() - t0 < 2000) {
      if (window.__lots.has({ lot: 1 }, 9, 0, 18)) return true;
      await new Promise((r) => setTimeout(r, 60));
    }
    return false;
  });
  check('a block someone else puts down appears, without a reload', r.t === 'did' && appears, r.said || r.why);

  // a logo block: drawn, named, and its shop's card (from Lot 2; then back
  // where the body stood, which the climb below walks from)
  const stood = await call(() => ({ x: window.__player.pos.x, z: window.__player.pos.z, yaw: window.__player.yaw }));
  const cOnLot2 = cellCentre('lot', LOT2, 11, 0, 19);
  await place(cOnLot2[0] + 0.6, cOnLot2[2] + (LOT2.yaw ? -2.6 : 2.6), LOT2.yaw ? 0 : Math.PI, 0.9);
  const logoAt = await onScreen([cOnLot2[0], cOnLot2[1] + 0.1, cOnLot2[2] + (LOT2.yaw ? -0.26 : 0.26)]);
  const logoLine = await mouseTo(logoAt, /logo block/);
  const dock = await call(() => {
    const rect = document.getElementById('logocard').getBoundingClientRect();
    return { right: innerWidth - rect.right, bottom: innerHeight - rect.bottom,
      chatTop: innerHeight - document.querySelector('#talk .say').getBoundingClientRect().top };
  });
  check('the logo card docks in the lower right clear of chat', dock.right === 16 &&
    dock.bottom >= dock.chatTop && dock.bottom <= 160, JSON.stringify(dock));
  const logoCard = await call(() => ({ card: window.__hands.card, text: document.getElementById('logocard')?.innerText || '',
    meshes: window.__lots.group.children.map((m) => m.name) }));
  check('logo blocks are drawn, all in one mesh, and the shops\' spots in another',
    logoCard.meshes.includes('logo_blocks') && logoCard.meshes.includes('logo_spots'), JSON.stringify(logoCard.meshes));
  // the notice case in Central Plaza posts both lists, as the server has them
  const served = await (await fetch(`http://127.0.0.1:${PORT}/lots`)).json();
  const posted = await call(async () => {
    const t0 = performance.now();
    while (performance.now() - t0 < 2000 && !window.__notice?.lines.some((l) => /^1\. /.test(l))) await new Promise((r) => setTimeout(r, 60));
    return { lines: window.__notice?.lines || [], mesh: !!window.__city.scene.getObjectByName('notice_case'),
      at: window.__notice?.places?.map((p) => [p.square, p.x, p.z]) };
  });
  const rowOf = (e, i) => `${i + 1}. ${e.name}: `;
  check('the notice case in Central Plaza posts all three logo rankings from the server',
    posted.mesh && posted.at?.[0]?.[0] === 'central_plaza' && posted.lines[0] === 'CITY OF OTRA — PUBLIC NOTICE' &&
    served.highest.length > 0 && served.most.length > 0 &&
    posted.lines.includes('The Long Haul') && served.farthest.length > 0 &&
    served.farthest.every((e, i) => posted.lines.includes(rowOf(e, i) + `${+e.m.toFixed(1)} m from home`)) &&
    served.highest.every((e, i) => posted.lines.some((l) => l.startsWith(rowOf(e, i)) && l.includes(`Shared Lot ${e.lot}`))) &&
    served.most.every((e, i) => posted.lines.some((l) => l.startsWith(rowOf(e, i)) && l.includes(`${e.count} block`))),
    JSON.stringify({ posted: posted.lines, highest: served.highest.map((e) => e.slug), most: served.most.map((e) => `${e.slug}:${e.count}`) }));
  // the front page's list says how high a lot goes, as high as the server
  // lets anyone build (it said "of 24" after lots went to 120: Robin, 2026-12-19)
  const told = await call(() => document.getElementById('highest')?.title || '');
  check('the front page\'s highest list says how high a lot goes, the same height the server builds to',
    LOT_GRID.h === LOT_H && served.highest.length > 0 &&
    served.highest.every((e) => told.includes(`layer ${e.y + 1} of ${LOT_H} on Shared Lot ${e.lot}`)),
    JSON.stringify({ page: LOT_GRID.h, server: LOT_H, title: told }));
  check('pointing at a logo block names it and shows its shop\'s card, with its site and a walk to it',
    logoLine.line.includes(`${SC.name} logo block`) && logoCard.card === SC.slug && /Visit /.test(logoCard.text) && /Walk to the shop/.test(logoCard.text),
    JSON.stringify({ line: logoLine.line, card: logoCard.card, text: logoCard.text.slice(0, 120) }));
  await place(stood.x, stood.z, stood.yaw);

  // climbing: one block up, not two; the island stays a wall
  await c.at(PILE2.x, PILE2.z + 2.2);
  await c.act('take', { pile: 'pile-2' }, 0, 0, 3);
  await c.at(two[0] + 1.0, two[2] - 1.4);
  r = await c.act('put', { lot: 1 }, 9, 1, 18);
  check('the stack for the climb is built', r.t === 'did', r.said || r.why);
  const climb = await call(async (q) => {
    const p = window.__player;
    const go = async (x, z) => {
      p.walkTo(x, z, {});
      for (let i = 0; i < 12; i++) { window.__city.step(15, 1 / 60, false); await new Promise((r) => setTimeout(r, 20)); }
      return { y: +p.pos.y.toFixed(2), walk: p.lastWalk };
    };
    const up = await go(q.one[0], q.one[2]);
    const down = await go(q.one[0], q.one[2] - 1.5);
    const stack = await go(q.two[0], q.two[2]);
    return { up, down, stack };
  }, { one, two });
  check('a body steps up onto one block', Math.abs(climb.up.y - 0.5) < 0.05, JSON.stringify(climb.up));
  check('and off it again', climb.down.y < 0.4, JSON.stringify(climb.down));
  check('but not onto two', climb.stack.y < 0.4, JSON.stringify(climb.stack));
  // a walk at the island's middle goes round it, never up onto it (its kerb,
  // 0.45 m, is kept taller than a step on purpose; js/roads.js)
  const island = await call(async () => {
    const p = window.__player;
    p.pos.set(-72, 0, -6.2);
    p.vel.set(0, 0, 0);
    p.stopWalk('cancelled');
    window.__city.step(10, 1 / 60, false);
    p.walkTo(-72, 0, {});
    let near = Infinity, high = 0;
    for (let i = 0; i < 40; i++) {
      window.__city.step(5, 1 / 60, false);
      near = Math.min(near, Math.hypot(p.pos.x + 72, p.pos.z));
      high = Math.max(high, p.pos.y);
      if (i % 8 === 7) await new Promise((r) => setTimeout(r, 20));
    }
    return { near: +near.toFixed(2), high: +high.toFixed(2) };
  });
  check('the roundabout\'s island is still a wall', island.near > 3.1 && island.high < 0.4, JSON.stringify(island));

  // Carrying, at eye level, the top third of a block's side puts on top of
  // it, and the rest against it. From eye level a block's top is a few
  // pixels: in the third tree run, aiming at the top of a stack hit its
  // front face nearly every time, and one cell was never built for it.
  await place(PILE1.x, PILE1.z - 2.4, 0);
  const took = await call(async () => {
    // the server hears where you are now, then you take one from the pile
    for (let i = 0; i < 6; i++) { window.__city.step(2, 1 / 60, false); await new Promise((r) => setTimeout(r, 60)); }
    const pile = window.__lots.things.find((t) => t.kind === 'pile' && t.at.pile === 'pile-1');
    for (const k of pile.blocks.keys()) {
      const [x, y, z] = k.split(',').map(Number);
      if (z > 1 || pile.blocks.has(`${x},${y + 1},${z}`)) continue;
      window.__presence.act('take', pile.at, x, y, z);
      for (let i = 0; i < 30 && !window.__presence.holding; i++) await new Promise((r) => setTimeout(r, 50));
      return window.__presence.holding;
    }
    return null;
  });
  const stack = lotCell(9, 1, 18);
  await place(stack[0] + 0.3, stack[2] - 2.4, 0, 0.1);
  await new Promise((r) => setTimeout(r, 300));   // a moment after picking up, as anyone takes
  const faceAt = (dy) => onScreen([stack[0], stack[1] + dy, stack[2] - 0.25]);
  const upper = await mouseTo(await faceAt(0.17), /x 9, y 2, z 18\)/);
  check('carrying, at eye level, the top third of a block\'s side puts it on top of that block',
    !!took && /^click to put the [\w ]+ block on top of a [\w ]+ block \(Shared Lot 1, x 9, y 2, z 18\)$/.test(upper.line), JSON.stringify(upper));
  const middle = await mouseTo(await faceAt(-0.05), /x 9, y 1, z 19\)/);
  check('and the rest of the side puts it against that side',
    /^click to put the [\w ]+ block against a [\w ]+ block \(Shared Lot 1, x 9, y 1, z 19\)$/.test(middle.line), JSON.stringify(middle));
  got = await clickAt(await faceAt(0.17));
  check('a click on the top third puts it on top', !got.holding && /, on Shared Lot 1, at x 9, y 2, z 18$/.test(got.line), JSON.stringify(got));

  // marks on the pile and the lot
  await place(-53, 0, 0.1);
  const marked = await call(async () => {
    window.__marks.set(true);
    for (let i = 0; i < 4; i++) { window.__city.step(1, 1 / 60, false); window.__marks.update(); await new Promise((r) => setTimeout(r, 230)); }
    window.__marks.update();
    return window.__marks.list;
  });
  const pileMark = marked.find((m) => m.kind === 'pile');
  check('a mark on the block pile, and on the lot', !!pileMark && /block pile by Shared Lot 1/.test(pileMark.said) && marked.some((m) => m.kind === 'lot'),
    JSON.stringify(marked.map((m) => m.said)));
  const walked = await call(async (n) => {
    const el = [...document.querySelectorAll('#marks .mark')].find((e) => e.getAttribute('aria-label')?.startsWith(`${n}:`));
    el.click();
    for (let i = 0; i < 20; i++) { window.__city.step(15, 1 / 60, false); await new Promise((r) => setTimeout(r, 20)); }
    const p = window.__player;
    return { x: +p.pos.x.toFixed(2), z: +p.pos.z.toFixed(2), walk: p.lastWalk };
  }, pileMark?.n);
  check('clicking the pile\'s mark walks you to it', walked.walk === 'arrived' && Math.hypot(walked.x - PILE1.x, walked.z - (PILE1.z - 2.4)) < 0.5,
    JSON.stringify(walked));
  // "Walk there" from the pile to the lot beside it: straight along the
  // pavement, not out to the middle of the boulevard and back (walk test 5)
  const hop = await call(() => { const w = window.__city.wayTo('boulevard-16'); return w && { length: +w.length.toFixed(1), lowestZ: +Math.min(...w.points.map((q) => q.z)).toFixed(2) }; });
  check('"Walk there" from the pile to the lot beside it walks straight there', !!hop && hop.length < 13 && hop.lowestZ > 3, JSON.stringify(hop));
  // none for the lot you stand on: its label sat over the tower being built
  await place(-48, 9, Math.PI);
  const onLot = await call(async () => {
    for (let i = 0; i < 4; i++) { window.__city.step(1, 1 / 60, false); window.__marks.update(); await new Promise((r) => setTimeout(r, 230)); }
    return window.__marks.list.map((m) => m.said);
  });
  check('no mark for the lot you stand on', !onLot.some((m) => /Shared Lot 1/.test(m)), JSON.stringify(onLot));

  // Pick up the logo and put it one row into the adjacent grid without moving.
  const pad = snap.sides.find(s => s.slug === 'promptfrenzy') || snap.sides[0];
  const pickup = snap.shops.find(s => s.slug === pad.slug);
  const yaw = pickup.yaw + Math.PI;
  const standByGrid = async (front) => {
    await place(front.x - Math.sin(yaw) * 1.55, front.z - Math.cos(yaw) * 1.55, yaw, 2.4);
    // With the render loop paused, step past the 10 Hz presence send interval.
    await wait(150);
    await call(() => window.__city.step(1, 1 / 60, false));
  };
  await standByGrid(pickup);
  const gotLogo = await clickAt(await onScreen(cellCentre('shop', pickup, 0, 0, 0)));
  check('pick up the logo in front of a side grid', gotLogo.holding === '@' + pad.slug, gotLogo.line);
  const cell = cellCentre('lot', pad.place, 1, 0, 7);
  cell[1] -= 0.25;
  const placedLogo = await clickAt(await onScreen(cell));
  const gridState = await (await fetch(`http://127.0.0.1:${PORT}/lots`)).json();
  check('place the logo on the first row from the same position', !placedLogo.holding &&
    gridState.sides.find(s => s.n === pad.n).blocks.some(([x,y,z,c]) => x === 1 && y === 0 && z === 7 && c === '@' + pad.slug), placedLogo.line);

  // Move the same logo to a different address and check the server's world.
  const lifted = await clickAt(await onScreen(cellCentre('lot', pad.place, 1, 0, 7)));
  check('lift the placed logo', lifted.holding === '@' + pad.slug, lifted.line);
  const other = snap.sides.find(s => s.n !== pad.n && s.place.yaw === pad.place.yaw);
  const front = snap.shops.find(s => s.slug === other.slug);
  await standByGrid(front);
  const target = cellCentre('lot', other.place, 0, 0, 7);
  target[1] -= 0.25;
  const movedLogo = await clickAt(await onScreen(target));
  const afterMove = await (await fetch(`http://127.0.0.1:${PORT}/lots`)).json();
  check('place a logo on another plot’s grid', !movedLogo.holding &&
    afterMove.sides.find(s => s.n === other.n).blocks.some(([x,y,z,c]) => x === 0 && y === 0 && z === 7 && c === '@' + pad.slug), movedLogo.line);

  const haulView = await call(() => ({ lines: window.__notice.lines, hud: document.getElementById('farthest').textContent }));
  check('The Long Haul updates on the board and in the help panel after a cross-plot move',
    afterMove.farthest.some(e => e.slug === pad.slug && e.lot === other.n) &&
    afterMove.farthest.every((e, i) => haulView.lines.includes(rowOf(e, i) + `${+e.m.toFixed(1)} m from home`) && haulView.hud.includes(e.name)));

  // --- everything recorded: a replay rebuilds the city -----------------------------
  // The whole day's record, replayed, against the city as it stands: GET /lots
  // for the blocks, and the visitors played here for who is where.
  const replayed = async () => {
    await wait(400);   // a position is kept within a quarter of a second
    const day = new Date().toISOString().slice(0, 10);
    const text = await (await fetch(`http://127.0.0.1:${PORT}/record/${day}`)).text();
    const lines = text.trim().split('\n').map((l) => JSON.parse(l));
    const s = emptyState();
    for (const l of lines) apply(s, l);
    const live = await (await fetch(`http://127.0.0.1:${PORT}/lots`)).json();
    const sameBlocks = (list, map) => JSON.stringify(list.map(([x, y, z, c]) => `${x},${y},${z}${c}`).sort()) ===
      JSON.stringify([...(map || new Map())].map(([k, c]) => `${k}${c}`).sort());
    const blocksOk = [...live.lots, ...live.sides].every((l) => sameBlocks(l.blocks, s.lots.get(l.n))) && live.piles.every((p) => sameBlocks(p.blocks, s.piles.get(p.id))) &&
      live.shops.every((sh) => sameBlocks(sh.blocks, s.shops.get(sh.slug)));
    return { lines, s, blocksOk };
  };
  const near = (q, p) => q && Math.hypot(q[0] - p[0], q[1] - p[1], q[2] - p[2]) < POS_MOVE_M;
  c.ws.send(JSON.stringify({ t: 'name', name: 'Builder C' }));
  c.ws.send(JSON.stringify({ t: 'say', text: 'kept for the replay', vol: 'normal' }));
  await c.at(two[0] + 2.5, two[2] - 3.0);
  const pageId = await call(() => window.__presence?.id ?? null).catch(() => null);
  let rec = await replayed();
  const evs = new Set(rec.lines.map((l) => l.ev));
  check('everything is recorded: arrivals, leavings, names, positions, what was said and what was built',
    ['here', 'arrive', 'leave', 'name', 'pos', 'say', 'build'].every((e) => evs.has(e)), [...evs].join(','));
  const ids = [...rec.s.people.keys()];
  check('a replay of the record rebuilds who is in the city, where each stands and the name they wear',
    rec.s.people.has(a.id) && rec.s.people.has(c.id) && !rec.s.people.has(b.id) && ids.length === 3 &&
      near(rec.s.people.get(a.id).p, a.p) && near(rec.s.people.get(c.id).p, c.p) &&
      rec.s.people.get(c.id).name === 'Builder C' && !rec.s.people.get(a.id).name,
    JSON.stringify({ people: ids.length, page: pageId, c: rec.s.people.get(c.id) }));
  check('and every block on the lots, the piles and the shops\' spots, exactly', rec.blocksOk);
  const half = rec.lines[Math.floor(rec.lines.length / 2)].at;
  const day = half.slice(0, 10);
  const part = (await (await fetch(`http://127.0.0.1:${PORT}/record/${day}?from=${encodeURIComponent(half)}`)).text()).trim().split('\n').map((l) => JSON.parse(l));
  const fromPart = emptyState();
  for (const l of part) apply(fromPart, l);
  check('a stretch of the record starts from everything as it stood, and ends where the whole day does',
    part[0].ev === 'here' && part[0].at === half && JSON.stringify([...fromPart.people.keys()].sort()) === JSON.stringify(ids.sort()) &&
      JSON.stringify([...fromPart.lots.get(1)].sort()) === JSON.stringify([...rec.s.lots.get(1)].sort()),
    `${part.length} of ${rec.lines.length} lines`);

  // --- a restart loses nothing ----------------------------------------------------
  for (const o of people.splice(0)) o.leave();
  await page.close();
  page = null;
  await wait(300);
  srv.kill('SIGTERM');
  await new Promise((r) => srv.once('exit', r));
  startServer();
  await serverUp();
  const d = visitor([0, 0, 0, 0]);
  people.push(d);
  await d.ready();
  const again = d.got.find((m) => m.t === 'blocks')?.lots.find((l) => l.n === 1)?.blocks.map(([x, y, z]) => `${x},${y},${z}`).sort();
  check('a restart loses nothing: the lots come back as they stood', again?.join(' ') === '10,0,19 10,1,19 6,0,17 9,0,18 9,1,18 9,2,18', again?.join(' '));
  rec = await replayed();
  check('after a restart, a replay of the record still rebuilds the city: only the one visitor here now, and every block',
    rec.s.people.size === 1 && rec.s.people.has(d.id) && near(rec.s.people.get(d.id).p, d.p) && rec.blocksOk,
    JSON.stringify([...rec.s.people.keys()]));
} catch (e) {
  check('the check ran', false, String(e.stack || e.message || e).slice(0, 400));
} finally {
  for (const o of people) o.leave();
  try { await page?.close(); } catch { /* gone */ }
  try { server?.close(); } catch { /* gone */ }
  // The server writes its lots and the record's last lines as it stops, so
  // wait for it to go before taking its folder away: removing the folder
  // while it still writes failed a run whose every check had passed.
  if (srv && srv.exitCode === null && srv.signalCode === null) {
    const gone = new Promise((r) => srv.once('exit', r));
    srv.kill('SIGTERM');
    if (!await Promise.race([gone.then(() => true), wait(5000).then(() => false)])) srv.kill('SIGKILL');
  }
  try {
    rmSync(LOT_DIR, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 });
  } catch (e) {
    console.log(`  (left ${LOT_DIR} behind: ${e.code || e.message})`);
  }
}

const failed = checks.filter((x) => !x.ok).length;
console.log(`\n${failed ? 'FAIL' : 'PASS'}  ${checks.length - failed}/${checks.length} checks`);
process.exit(failed ? 1 : 0);
