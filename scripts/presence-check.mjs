// The presence gate.
//
// One rule, and it is a promise made to RFL rather than an implementation
// detail: A FULL HOUSE MUST NOT TAKE THE BROADCAST OFF THE AIR. The presence
// server turns citizens away past HARD_CAP so per-client bandwidth stays
// bounded, and their Twitch channel is a continuous capture of /broadcast —
// so a camera queuing behind 150 visitors on the busiest night of the season
// is exactly the failure nobody would notice until it happened. Cameras
// declare themselves at the door with `?observe=1` and are counted and capped
// separately.
//
// Nothing else in CI touches server/, so this is the only thing standing
// between that promise and a quiet regression.
//
// Talking is here too (docs/agent-presence/design.md): a line is heard by
// everyone within earshot of where it was said and by nobody else, a camera
// has no voice, lines are cleaned and rate-limited, and every line passed on
// is appended to the log.
//
// And name tags: a typed name is cleaned, refused if too long (never cut),
// and may not be a shop's name;
// a shop's name is worn only with a signature from the key on the shop's page
// (each signature once, the clock checked, the page read at most once per
// few minutes whatever arrives); a tag is sent to people near once per change.
//
//   node scripts/presence-check.mjs [--port 8799]
import { spawn } from 'node:child_process';
import { createServer } from 'node:http';
import { generateKeyPairSync, sign } from 'node:crypto';
import { mkdtempSync, readFileSync, readdirSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { WebSocket } from 'ws';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';

const argv = process.argv.slice(2);
const arg = (n, d) => { const i = argv.indexOf(`--${n}`); return i >= 0 && argv[i + 1] ? argv[i + 1] : d; };
const PORT = Number(arg('port', '8799'));
const SERVER = join(dirname(fileURLToPath(import.meta.url)), '..', 'server', 'presence.mjs');
// Read the server's own numbers rather than restating them: a check that keeps
// its own copy of HARD_CAP passes happily after someone changes the server's.
const src = await import('node:fs').then((fs) => fs.readFileSync(SERVER, 'utf8'));
const HARD_CAP = Number(src.match(/const HARD_CAP = (\d+)/)?.[1]);
const OBSERVER_CAP = Number(src.match(/const OBSERVER_CAP = (\d+)/)?.[1]);
const EARSHOT = JSON.parse(src.match(/const EARSHOT = (\{[^}]+\})/)?.[1].replace(/(\w+):/g, '"$1":') || '{}');
const SAY_MAX = Number(src.match(/const SAY_MAX = (\d+)/)?.[1]);
const NAME_MAX = Number(src.match(/const NAME_MAX = (\d+)/)?.[1]);
const NAME_BURST = Number(src.match(/const NAME_BURST = (\d+)/)?.[1]);

const checks = [];
const check = (name, ok, detail = '') => {
  checks.push({ name, ok, detail });
  console.log(`  ${ok ? 'PASS' : 'FAIL'}  ${name}${detail ? ` — ${detail}` : ''}`);
  return ok;
};

console.log(`presence check — cap ${HARD_CAP} citizens + ${OBSERVER_CAP} cameras, on :${PORT}\n`);

// The city's listings and two shops' pages, served here: Tidepool publishes a
// key, Driftwood doesn't, and Welcome Hall is one of the city's own plots.
const SITES_PORT = PORT + 100;
const key = (() => {
  const { publicKey, privateKey } = generateKeyPairSync('ed25519');
  return { privateKey, hex: publicKey.export({ type: 'spki', format: 'der' }).subarray(-32).toString('hex') };
})();
const stranger = generateKeyPairSync('ed25519').privateKey;
const pageReads = {};
const sitesSrv = createServer((req, res) => {
  const page = req.url.slice(1);
  pageReads[page] = (pageReads[page] || 0) + 1;
  const at = (slug) => `http://127.0.0.1:${SITES_PORT}/${slug}`;
  if (req.url === '/plots/index.json') {
    res.setHeader('content-type', 'application/json');
    return res.end(JSON.stringify({ lots: [
      { slug: 'tidepool', name: 'Tidepool', url: at('tidepool') },
      { slug: 'driftwood', name: 'Driftwood', url: at('driftwood') },
      { slug: 'welcome-hall', name: 'Welcome Hall', url: 'https://otra.city/welcome' },
    ] }));
  }
  res.setHeader('content-type', 'text/html');
  if (page === 'tidepool') return res.end(`<html><head><meta name="otra-city-lot-key" content="ed25519:${key.hex}"></head><body>tidepool</body></html>`);
  if (page === 'driftwood') return res.end('<html><body>driftwood, no key</body></html>');
  res.statusCode = 404;
  res.end();
});
await new Promise((r) => sitesSrv.listen(SITES_PORT, '127.0.0.1', r));

const LOG_DIR = mkdtempSync(join(tmpdir(), 'otra-talk-'));
const srv = spawn(process.execPath, [SERVER], {
  env: { ...process.env, PORT: String(PORT), TALK_LOG_DIR: LOG_DIR, SITES_URL: `http://127.0.0.1:${SITES_PORT}/plots/index.json` },
  stdio: ['ignore', 'pipe', 'pipe'] });
let srvOut = '';
srv.stdout.on('data', (d) => { srvOut += d; });
const sockets = [];
/** Open one client and wait for the server's verdict: 'hi' (admitted) or 'full'. */
const open = (query = '') => new Promise((res) => {
  const ws = new WebSocket(`ws://127.0.0.1:${PORT}${query}`);
  sockets.push(ws);
  let id = null;
  const done = (verdict) => res({ ws, verdict, id });
  ws.on('message', (d) => { try { const m = JSON.parse(d); if (m.t === 'hi' || m.t === 'full') { id = m.id || null; done(m.t); } } catch { /* not a verdict */ } });
  ws.on('error', () => done('error'));
  setTimeout(() => done('timeout'), 10000);
});

try {
  // The server binds asynchronously; a client that races it gets 'error'.
  for (let i = 0; i < 50; i++) {
    const probe = await open();
    if (probe.verdict === 'hi') { probe.ws.close(); break; }
    await new Promise((r) => setTimeout(r, 100));
  }

  // --- talking -------------------------------------------------------------
  // Five people on a line along x: a speaker at 0, others at 1.5, 6, 18 and
  // 40 m, and a camera at 1 m; one more at 100 m, beyond anyone's people
  // near, for the maps. Each keeps every message it is sent.
  const wait = (ms) => new Promise((r) => setTimeout(r, ms));
  const people = {};
  for (const [name, x, q] of [['a', 0], ['b', 1.5], ['c', 6], ['d', 18], ['e', 40], ['cam', 1, '?observe=1'], ['late', 3], ['far', 100]]) {
    const o = await open(q || '');
    o.got = [];
    o.ws.on('message', (d) => { try { const m = JSON.parse(d); o.got.push(m); if (m.t === 'peers') o.lastPeers = m.peers; } catch { /* not JSON */ } });
    if (name !== 'late') o.ws.send(JSON.stringify({ t: 'pos', p: [x, 0, 0, 0] }));
    people[name] = o;
  }
  await wait(300);
  const said = (o, text) => o.got.filter((m) => m.t === 'heard' && m.text === text).length;
  const heardBy = (text) => Object.keys(people).filter((n) => said(people[n], text));
  const sayAs = async (o, text, vol) => { o.ws.send(JSON.stringify({ t: 'say', text, vol })); await wait(250); };
  await sayAs(people.a, 'hello at a normal voice', 'normal');
  check(`a normal voice carries ${EARSHOT.normal} m and no further, the speaker hearing it too`,
    heardBy('hello at a normal voice').join() === 'a,b,c,cam', heardBy('hello at a normal voice').join());
  await sayAs(people.a, 'HELLO LOUDLY', 'loud');
  check(`a loud one carries ${EARSHOT.loud} m`, heardBy('HELLO LOUDLY').join() === 'a,b,c,d,cam', heardBy('HELLO LOUDLY').join());
  await sayAs(people.a, 'psst', 'quiet');
  check(`a quiet one carries ${EARSHOT.quiet} m`, heardBy('psst').join() === 'a,b,cam', heardBy('psst').join());
  await sayAs(people.a, 'one line too many', 'normal');
  const hushed = people.a.got.filter((m) => m.t === 'unheard').map((m) => m.why);
  check('a fourth line at once is not passed on, and the speaker is told why', heardBy('one line too many').length === 0 && hushed.includes('too fast'), hushed.join() || 'no answer');
  const trick = 'hi\u202Ethere\n\n\tfriend\u200b ' + 'x'.repeat(40);
  await sayAs(people.b, trick, 'shout');
  const got = people.c.got.find((m) => m.t === 'heard' && m.id && m.text.startsWith('hi'));
  check('a line is cleaned, and an unknown volume is normal',
    !!got && got.text === 'hi there friend ' + 'x'.repeat(40) && got.vol === 'normal' && !/[\u0000-\u001f\u200b\u202e]/.test(got.text),
    got ? `${JSON.stringify(got.text.slice(0, 24))}…, ${got.vol}` : 'not heard');
  // Too long is refused, never cut: a cut line loses its end without a word
  // (walk test 4), and the speaker is the one who can say it shorter.
  await sayAs(people.b, 'w'.repeat(SAY_MAX), 'normal');
  await sayAs(people.b, 'v'.repeat(SAY_MAX + 1), 'normal');
  const whole = people.c.got.find((m) => m.t === 'heard' && m.text.startsWith('www'));
  const refusedLong = people.b.got.filter((m) => m.t === 'unheard').map((m) => m.why).find((w) => /too long/.test(w));
  check(`a line of ${SAY_MAX} characters is heard whole; a longer one is refused, not cut, and its speaker told why`,
    whole?.text === 'w'.repeat(SAY_MAX) && !people.c.got.some((m) => m.t === 'heard' && m.text.startsWith('vvv')) && !!refusedLong,
    `${whole ? Array.from(whole.text).length : 'no'} heard whole; ${refusedLong || 'no reason given'}`);
  await sayAs(people.cam, 'a camera speaking', 'normal');
  await sayAs(people.late, 'before standing anywhere', 'normal');
  const seenLate = people.a.got.some((m) => m.t === 'peers' && m.peers.some(([pid]) => pid === people.late.id));
  check('someone who has not yet said where they stand is in nobody\'s list of people near',
    !!people.late.id && !seenLate && people.a.got.some((m) => m.t === 'peers' && m.peers.length));
  check('a camera has no voice, nor has someone not yet in the city',
    heardBy('a camera speaking').length === 0 && heardBy('before standing anywhere').length === 0
      && people.cam.got.some((m) => m.t === 'unheard') && people.late.got.some((m) => m.t === 'unheard'));
  // everyone, for the maps (2026-12-18): every page but a camera's is sent
  // where each person in the city stands, near or far, its own page among
  // them; not cameras, not those not yet anywhere
  for (let i = 0; i < 25 && !people.late.got.some((m) => m.t === 'people' && m.people.length === 6); i++) await wait(100);
  const lastPeople = (o) => o.got.filter((m) => m.t === 'people').at(-1)?.people || [];
  const listedFor = (o) => lastPeople(o).map(([pid]) => Object.keys(people).find((n) => people[n].id === pid)).sort().join();
  const farAt = lastPeople(people.a).find(([pid]) => pid === people.far.id);
  check('everyone is on the maps: every page is sent where each person in the city stands, near or far, a page not yet in the city too; never a camera, or anyone not yet anywhere',
    listedFor(people.late) === 'a,b,c,d,e,far' && listedFor(people.a) === 'a,b,c,d,e,far' && JSON.stringify(farAt?.slice(1)) === '[100,0]'
      && !people.a.got.some((m) => m.t === 'peers' && m.peers.some(([pid]) => pid === people.far.id))
      && !people.cam.got.some((m) => m.t === 'people'),
    `late is sent ${listedFor(people.late) || 'nothing'}, a ${listedFor(people.a) || 'nothing'}, far at ${JSON.stringify(farAt)}, the camera ${people.cam.got.filter((m) => m.t === 'people').length} list(s)`);
  const fresh = new WebSocket(`ws://127.0.0.1:${PORT}`);
  sockets.push(fresh);
  const freshGot = [];
  fresh.on('message', (d) => { try { freshGot.push(JSON.parse(d)); } catch { /* not JSON */ } });
  await wait(300);
  check('a page is sent everyone as it connects, not only when someone next moves',
    freshGot.some((m) => m.t === 'people' && m.people.length === 6), freshGot.map((m) => m.t).join());
  fresh.close();
  const files = readdirSync(LOG_DIR);
  const lines = files.flatMap((f) => readFileSync(join(LOG_DIR, f), 'utf8').trim().split('\n')).map((l) => JSON.parse(l));
  check('every line passed on is in the log, with who, where, how loud and how many heard it, and nothing else is',
    lines.length === 5 && lines.every((l) => l.at && l.id && Array.isArray(l.p) && l.vol && l.text && Number.isInteger(l.heard))
      && lines.map((l) => l.heard).join() === '2,3,1,2,2',
    `${lines.length} lines in ${files.length} file(s), heard by ${lines.map((l) => l.heard).join()}`);
  // the last one left is told the others have gone, once
  for (const [n, o] of Object.entries(people)) if (n !== 'a') o.ws.close();
  await wait(300);
  people.a.got.length = 0;
  await wait(500);
  const told = people.a.got.filter((m) => m.t === 'peers');
  check('the last visitor left is told, once, that nobody is near',
    told.length <= 1 && (told.length === 1 ? told[0].peers.length === 0 : people.a.lastPeers?.length === 0),
    `${told.length} empty list(s) in 0.5 s`);
  people.a.ws.close();
  await wait(300);

  // --- name tags -----------------------------------------------------------
  for (let i = 0; i < 50 && !/listings: \d+ sites/.test(srvOut); i++) await wait(100);
  check('the server reads the city\'s listings', /listings: 3 sites/.test(srvOut), srvOut.match(/listings: .*/)?.[0] || 'no listings line');
  const person = async (x, q = '') => {
    const o = await open(q);
    o.got = [];
    o.ws.on('message', (d) => { try { o.got.push(JSON.parse(d)); } catch { /* not JSON */ } });
    o.ws.send(JSON.stringify({ t: 'pos', p: [x, 0, 0, 0] }));
    return o;
  };
  // the answer to the next name sent: {t:'named'} or {t:'unnamed'}
  const wearAs = async (o, msg) => {
    const from = o.got.length;
    o.ws.send(JSON.stringify({ t: 'name', ...msg }));
    for (let i = 0; i < 60; i++) {
      const m = o.got.slice(from).find((x) => x.t === 'named' || x.t === 'unnamed');
      if (m) return m;
      await wait(50);
    }
    return { t: 'nothing' };
  };
  const signed = (site, { ts = new Date().toISOString(), by = key.privateKey, use = 'presence' } = {}) => {
    const payload = JSON.stringify({ site, ts, for: use });
    return { payload, sig: sign(null, Buffer.from(payload, 'utf8'), by).toString('hex') };
  };
  // what `watcher` has been told of `o`'s tag since `from`: the third elements
  const toldOf = (watcher, o, from = 0) => watcher.got.slice(from).filter((m) => m.t === 'peers')
    .flatMap((m) => m.peers).filter((e) => e[0] === o.id && e.length >= 3).map((e) => e[2]);

  const watcher = await person(3);
  const robin = await person(0);
  await wait(300);
  let from = watcher.got.length;
  const r1 = await wearAs(robin, { name: '  Robin\u202E  the\n Builder ✓ ' });
  await wait(400);
  check('a typed name is cleaned, loses any tick (a shop\'s mark), and is worn', r1.t === 'named' && r1.name === 'Robin the Builder' && !r1.site, JSON.stringify(r1));
  const told1 = toldOf(watcher, robin, from);
  check('people near are told it once, not ten times a second',
    told1.length === 1 && told1[0]?.name === 'Robin the Builder' && !told1[0].site, JSON.stringify(told1));
  const r2 = await wearAs(robin, { name: 'x'.repeat(NAME_MAX) });
  check(`a typed name of ${NAME_MAX} characters is worn whole`, r2.name === 'x'.repeat(NAME_MAX), JSON.stringify(r2));
  const lanky = await person(3);
  const rLong = await wearAs(lanky, { name: 'y'.repeat(NAME_MAX + 1) });
  lanky.ws.close();
  check('a longer one is refused, not cut, and its wearer told why', rLong.t === 'unnamed' && /too long/.test(rLong.why), JSON.stringify(rLong));
  const r3 = await wearAs(robin, { name: 'TIDE pool ✓' });
  check('a typed name may not be a shop\'s name, however it is spelt', r3.t === 'unnamed' && /shop's name/.test(r3.why), r3.why);
  const r4 = await wearAs(robin, { name: 'Robin again' });
  check(`${NAME_BURST} names at once, then too fast`, r4.t === 'unnamed' && r4.why === 'too fast', JSON.stringify(r4));
  robin.ws.send(JSON.stringify({ t: 'say', text: 'named words', vol: 'normal' }));
  await wait(300);
  const heardNamed = watcher.got.find((m) => m.t === 'heard' && m.text === 'named words');
  check('a line heard says the name its speaker wears', heardNamed?.name === 'x'.repeat(NAME_MAX) && !heardNamed.site, JSON.stringify(heardNamed));

  const ann = await person(2);
  await wait(300);
  await wearAs(ann, { name: 'Ann' });
  await wait(300);
  from = watcher.got.length;
  const off = await wearAs(ann, { name: '' });
  await wait(300);
  check('an empty name takes it off, and people near are told', off.t === 'named' && off.name === null &&
    JSON.stringify(toldOf(watcher, ann, from)) === '[null]', JSON.stringify(toldOf(watcher, ann, from)));

  const shop = await person(1);
  await wait(300);
  from = watcher.got.length;
  const firstSig = signed('tidepool');
  const s1 = await wearAs(shop, firstSig);
  await wait(300);
  check('a shop\'s agent wears the shop\'s name with a signature from the key on its page',
    s1.t === 'named' && s1.name === 'Tidepool' && s1.site === 'tidepool' && /^[0-9a-f]{32}$/.test(s1.token || ''), JSON.stringify(s1));
  check('people near are told it is the shop', JSON.stringify(toldOf(watcher, shop, from)) === '[{"name":"Tidepool","site":"tidepool"}]',
    JSON.stringify(toldOf(watcher, shop, from)));
  shop.ws.send(JSON.stringify({ t: 'say', text: 'from the shop', vol: 'normal' }));
  await wait(300);
  const heardShop = watcher.got.find((m) => m.t === 'heard' && m.text === 'from the shop');
  check('a line heard from a shop\'s agent says which shop', heardShop?.name === 'Tidepool' && heardShop.site === 'tidepool', JSON.stringify(heardShop));

  const refusals = [
    ['the same signature again (copied off the wire)', firstSig, /has been used/],
    ['a stale one', signed('tidepool', { ts: new Date(Date.now() - 20 * 60e3).toISOString() }), /current time/],
    ['one signed for something else', signed('tidepool', { use: 'lot' }), /for: "presence"/],
    ['one from a key the shop does not publish', signed('tidepool', { by: stranger }), /does not match/],
    ['a shop that publishes no key', signed('driftwood'), /does not publish a key/],
    ['one of the city\'s own plots', signed('welcome-hall'), /city's own plots/],
    ['a site not in the city', signed('nowhere'), /not a site listed/],
  ];
  const why = [];
  const refused = [];
  let refusedAll = true;
  for (const [what, msg, want] of refusals) {
    const o = await person(5);
    refused.push(o);
    const r = await wearAs(o, msg);
    const ok = r.t === 'unnamed' && want.test(r.why);
    refusedAll &&= ok;
    if (!ok) why.push(`${what}: ${JSON.stringify(r)}`);
  }
  check('refused: ' + refusals.map(([w]) => w).join('; '), refusedAll, why.join(' | '));
  check('a bad signature does not make the city read the shop\'s page again', pageReads.tidepool === 1, `read ${pageReads.tidepool} time(s)`);

  const back = await person(1.2);
  const r5 = await wearAs(back, { token: s1.token });
  check('after a reconnect, the token puts the shop\'s name back on', r5.t === 'named' && r5.site === 'tidepool' && !r5.token, JSON.stringify(r5));
  const bogus = await person(1.4);
  const r6 = await wearAs(bogus, { token: 'f'.repeat(32) });
  check('a made-up token puts nothing on', r6.t === 'unnamed' && /expired/.test(r6.why), JSON.stringify(r6));
  const cam = await person(1, '?observe=1');
  const r7 = await wearAs(cam, { name: 'The Camera' });
  check('a camera wears no name', r7.t === 'unnamed', JSON.stringify(r7));
  const logged = readdirSync(LOG_DIR).flatMap((f) => readFileSync(join(LOG_DIR, f), 'utf8').trim().split('\n')).map((l) => JSON.parse(l));
  const shopLine = logged.find((l) => l.text === 'from the shop');
  check('the log keeps the name a line was said under', shopLine?.name === 'Tidepool' && shopLine.site === 'tidepool' &&
    logged.find((l) => l.text === 'named words')?.name === 'x'.repeat(NAME_MAX), JSON.stringify(shopLine));
  for (const o of [watcher, robin, ann, shop, back, bogus, cam, ...refused]) o.ws.close();
  await wait(300);

  const citizens = [];
  for (let i = 0; i < HARD_CAP; i++) citizens.push(await open());
  const admitted = citizens.filter((c) => c.verdict === 'hi').length;
  check(`the house holds ${HARD_CAP} citizens`, admitted === HARD_CAP, `${admitted} admitted`);

  const extra = await open();
  check('the next citizen is turned away rather than silently dropped', extra.verdict === 'full', extra.verdict);

  const camera = await open('?observe=1');
  check('a camera is admitted to a full house', camera.verdict === 'hi', camera.verdict);

  const cameras = [];
  for (let i = 0; i < OBSERVER_CAP; i++) cameras.push(await open('?observe=1'));
  const tooMany = await open('?observe=1');
  check('cameras have a cap of their own', tooMany.verdict === 'full',
    `${cameras.filter((c) => c.verdict === 'hi').length + 1} admitted, then ${tooMany.verdict}`);
} finally {
  for (const ws of sockets) { try { ws.close(); } catch { /* already gone */ } }
  srv.kill();
  sitesSrv.close();
  rmSync(LOG_DIR, { recursive: true, force: true });
}

const failed = checks.filter((c) => !c.ok).length;
console.log(`\n${failed ? 'FAIL' : 'PASS'}  ${checks.length - failed}/${checks.length} checks`);
process.exit(failed ? 1 : 0);
