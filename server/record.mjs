// Everything in the city kept, so any moment can be played back
// (docs/agent-presence/first-event.md, "Recording everything"; Robin,
// 2026-12-17: "I also want the event to be replayable, so can we make sure
// we're logging everything for that?").
//
// What is said is kept by presence.mjs (talk/<day>.jsonl) and building by
// blocks.mjs (lots/history/<day>.jsonl). This keeps the rest, one JSON line
// each in record/<day>.jsonl, only ever added to:
//   {at, ev:'here', people, lots, piles, shops}  everything as it stands: when the
//       server starts and when a day begins, so a replay can start from any
//       day's file without reading the ones before it;
//   {at, ev:'arrive', id, p, name?, site?}  someone in the city, at the
//       first place they say they stand (a broadcast camera is nobody, and
//       is never kept);
//   {at, ev:'leave', id}
//   {at, ev:'name', id, name, site?}  a tag put on or changed; null: off
//   {at, ev:'pos', id, p:[x, y, z, yaw]}  at most four a second each, and
//       only after a 10 cm move or a 5° turn: nothing while standing still.
// What someone carries follows from the building lines. A person is a random
// id for one visit and the name they chose to wear; no address is kept.
// Reading it back is lib/record.mjs; GET /record serves it to anyone.
import { appendFileSync, createReadStream, mkdirSync, readdirSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { createInterface } from 'node:readline';
import { once } from 'node:events';
import { apply, emptyState, hereLine, mergeByTime } from '../lib/record.mjs';

export const POS_EVERY_MS = 250;
export const POS_MOVE_M = 0.1;
export const POS_TURN_RAD = (5 * Math.PI) / 180;

const r2 = (v) => Math.round(v * 100) / 100;
const roundP = (p) => p.map(r2);
const tagOf = (me) => ({ ...(me.tag?.name ? { name: me.tag.name } : {}), ...(me.tag?.site ? { site: me.tag.site } : {}) });

// `people()` is every client of the presence server ({id, p, observe, tag,
// hold}); `world()` the lots, piles and shops' spots as they stand ({lots, piles, shops}).
export function createRecorder({ dir = '', now = () => Date.now(), people = () => [], world = () => ({}), log = console.error } = {}) {
  let day = null;
  let waiting = [];         // [day, json] not yet written
  const add = (line) => { waiting.push([line.at.slice(0, 10), JSON.stringify(line)]); };
  function flush() {
    if (!waiting.length) return;
    const out = waiting;
    waiting = [];
    if (!dir) return;
    const byDay = new Map();
    for (const [d, json] of out) byDay.set(d, (byDay.get(d) || '') + json + '\n');
    try {
      mkdirSync(dir, { recursive: true });
      for (const [d, text] of byDay) appendFileSync(join(dir, `${d}.jsonl`), text);
    } catch (e) { log(`record not written: ${e.message}`); }
  }
  // The time for a line, and a new day (or a server just started) begins
  // with everything as it stands.
  function stamp() {
    const at = new Date(now()).toISOString();
    if (at.slice(0, 10) !== day) {
      day = at.slice(0, 10);
      add({ at, ev: 'here',
        people: people().filter((me) => me.recorded).map((me) => ({ id: me.id, p: me.recP, ...tagOf(me), ...(me.hold ? { hold: me.hold } : {}) })),
        ...world() });
    }
    return at;
  }

  // Told after every position message: the first place a citizen stands is
  // their arrival; someone who turns out to be a camera has left.
  function seen(me) {
    if (me.observe) return gone(me);
    if (me.recorded) return;
    const at = stamp();
    me.recorded = true;
    me.recP = roundP(me.p);
    add({ at, ev: 'arrive', id: me.id, p: me.recP, ...tagOf(me) });
  }
  function gone(me) {
    if (!me?.recorded) return;
    const at = stamp();
    me.recorded = false;
    add({ at, ev: 'leave', id: me.id });
  }
  function named(me) {
    if (!me?.recorded) return;
    add({ at: stamp(), ev: 'name', id: me.id, name: me.tag?.name ?? null, ...(me.tag?.site ? { site: me.tag.site } : {}) });
  }
  function sample() {
    const at = stamp();
    for (const me of people()) {
      if (!me.recorded) continue;
      const p = roundP(me.p);
      const q = me.recP;
      const moved = Math.hypot(p[0] - q[0], p[1] - q[1], p[2] - q[2]) >= POS_MOVE_M;
      const turned = Math.abs(Math.atan2(Math.sin(p[3] - q[3]), Math.cos(p[3] - q[3]))) >= POS_TURN_RAD;
      if (!moved && !turned) continue;
      me.recP = p;
      add({ at, ev: 'pos', id: me.id, p });
    }
    flush();
  }
  stamp();
  const timer = setInterval(sample, POS_EVERY_MS);
  timer.unref?.();
  return {
    seen, gone, named, sample, flush,
    // the server stopping: everyone leaves, and the lines are written
    close() {
      clearInterval(timer);
      for (const me of people()) gone(me);
      flush();
    },
  };
}

// --- Reading it back over HTTP ---------------------------------------------------
const DAY = /^\d{4}-\d{2}-\d{2}$/;

async function* linesOf(path, mark) {
  let input;
  try {
    input = createReadStream(path);
    await once(input, 'open');
  } catch (e) {
    if (e.code === 'ENOENT') return;
    throw e;
  }
  for await (const text of createInterface({ input, crlfDelay: Infinity })) {
    if (!text) continue;
    let line;
    try { line = JSON.parse(text); } catch { continue; }
    if (typeof line?.at !== 'string') continue;
    yield mark ? { ev: mark, ...line } : line;
  }
}

// The files for one day, merged in time order.
export function readDay(dirs, day) {
  const src = [];
  if (dirs.record) src.push(linesOf(join(dirs.record, `${day}.jsonl`)));
  if (dirs.build) src.push(linesOf(join(dirs.build, `${day}.jsonl`), 'build'));
  if (dirs.talk) src.push(linesOf(join(dirs.talk, `${day}.jsonl`), 'say'));
  return mergeByTime(src);
}

function days(dirs) {
  const found = new Map();
  for (const dir of [dirs.record, dirs.build, dirs.talk]) {
    if (!dir) continue;
    let names = [];
    try { names = readdirSync(dir); } catch { continue; }
    for (const f of names) {
      const d = f.replace(/\.jsonl$/, '');
      if (!DAY.test(d)) continue;
      let bytes = 0;
      try { bytes = statSync(join(dir, f)).size; } catch { /* gone */ }
      found.set(d, (found.get(d) || 0) + bytes);
    }
  }
  return [...found].sort(([a], [b]) => a.localeCompare(b)).map(([day, bytes]) => ({ day, bytes }));
}

// GET /record: the days kept. GET /record/<day>: that day as JSON lines, in
// time order; with ?from= and ?to= (times), only that stretch, beginning
// with everything as it stood at `from`.
export async function serveRecord(req, res, dirs) {
  const url = new URL(req.url, 'http://x');
  const head = { 'access-control-allow-origin': '*', 'cache-control': 'no-store' };
  if (url.pathname === '/record' || url.pathname === '/record/') {
    res.writeHead(200, { ...head, 'content-type': 'application/json' });
    res.end(JSON.stringify({
      about: 'Everything in otra.city, kept to be played back: GET /record/<day> for a day as JSON lines, ?from=&to= (ISO times) for a stretch of it. Lines: ev here|arrive|leave|name|pos (people), say (a line said), build (a block picked up or put down).',
      days: days(dirs),
    }));
    return;
  }
  const day = url.pathname.slice('/record/'.length).replace(/\.jsonl$/, '');
  if (!DAY.test(day)) {
    res.writeHead(404, { ...head, 'content-type': 'text/plain' });
    res.end('a day is /record/YYYY-MM-DD\n');
    return;
  }
  const from = url.searchParams.get('from') || '';
  const to = url.searchParams.get('to') || '';
  res.writeHead(200, { ...head, 'content-type': 'application/x-ndjson',
    'content-disposition': `inline; filename="otra-city-${day}.jsonl"` });
  const write = async (line) => { if (!res.write(JSON.stringify(line) + '\n')) await once(res, 'drain'); };
  const state = from ? emptyState() : null;
  let started = !from;
  try {
    for await (const line of readDay(dirs, day)) {
      if (res.destroyed) return;
      if (to && line.at > to) break;
      if (!started) {
        if (line.at < from) { apply(state, line); continue; }
        started = true;
        await write(hereLine(state, from));
      }
      await write(line);
    }
    if (!started) await write(hereLine(state, from));
  } catch (e) {
    console.error('record not read:', e.message);
  }
  res.end();
}
