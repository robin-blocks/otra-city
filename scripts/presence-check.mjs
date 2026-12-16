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
//   node scripts/presence-check.mjs [--port 8799]
import { spawn } from 'node:child_process';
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

const checks = [];
const check = (name, ok, detail = '') => {
  checks.push({ name, ok, detail });
  console.log(`  ${ok ? 'PASS' : 'FAIL'}  ${name}${detail ? ` — ${detail}` : ''}`);
  return ok;
};

console.log(`presence check — cap ${HARD_CAP} citizens + ${OBSERVER_CAP} cameras, on :${PORT}\n`);

const LOG_DIR = mkdtempSync(join(tmpdir(), 'otra-talk-'));
const srv = spawn(process.execPath, [SERVER], { env: { ...process.env, PORT: String(PORT), TALK_LOG_DIR: LOG_DIR }, stdio: ['ignore', 'pipe', 'pipe'] });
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
  // 40 m, and a camera at 1 m. Each keeps every message it is sent.
  const wait = (ms) => new Promise((r) => setTimeout(r, ms));
  const people = {};
  for (const [name, x, q] of [['a', 0], ['b', 1.5], ['c', 6], ['d', 18], ['e', 40], ['cam', 1, '?observe=1'], ['late', 3]]) {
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
  const trick = 'hi\u202Ethere\n\n\tfriend\u200b ' + 'x'.repeat(400);
  await sayAs(people.b, trick, 'shout');
  const got = people.c.got.find((m) => m.t === 'heard' && m.id && m.text.startsWith('hi'));
  check(`a line is cleaned and cut to ${SAY_MAX} characters, and an unknown volume is normal`,
    !!got && got.text.startsWith('hi there friend x') && Array.from(got.text).length === SAY_MAX && got.vol === 'normal' && !/[\u0000-\u001f\u200b\u202e]/.test(got.text),
    got ? `${Array.from(got.text).length} chars, ${got.vol}` : 'not heard');
  await sayAs(people.cam, 'a camera speaking', 'normal');
  await sayAs(people.late, 'before standing anywhere', 'normal');
  const seenLate = people.a.got.some((m) => m.t === 'peers' && m.peers.some(([pid]) => pid === people.late.id));
  check('someone who has not yet said where they stand is in nobody\'s list of people near',
    !!people.late.id && !seenLate && people.a.got.some((m) => m.t === 'peers' && m.peers.length));
  check('a camera has no voice, nor has someone not yet in the city',
    heardBy('a camera speaking').length === 0 && heardBy('before standing anywhere').length === 0
      && people.cam.got.some((m) => m.t === 'unheard') && people.late.got.some((m) => m.t === 'unheard'));
  const files = readdirSync(LOG_DIR);
  const lines = files.flatMap((f) => readFileSync(join(LOG_DIR, f), 'utf8').trim().split('\n')).map((l) => JSON.parse(l));
  check('every line passed on is in the log, with who, where, how loud and how many heard it, and nothing else is',
    lines.length === 4 && lines.every((l) => l.at && l.id && Array.isArray(l.p) && l.vol && l.text && Number.isInteger(l.heard))
      && lines.map((l) => l.heard).join() === '2,3,1,2',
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
  rmSync(LOG_DIR, { recursive: true, force: true });
}

const failed = checks.filter((c) => !c.ok).length;
console.log(`\n${failed ? 'FAIL' : 'PASS'}  ${checks.length - failed}/${checks.length} checks`);
process.exit(failed ? 1 : 0);
