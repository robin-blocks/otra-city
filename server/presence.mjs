// otra.city presence server — the simplest thing that works.
// One process, one room (one street segment), JSON over WebSocket.
//
//   node server/presence.mjs           # listens on :8787 (PORT env to change)
//
// Protocol: client sends {t:'pos', p:[x,y,z,yaw]} at ~10 Hz, optionally with
// observe:true — a broadcast camera, which receives peers but is never sent
// to anyone as one. A camera also says so in its connect URL (?observe=1),
// because the cap has to be decided before the first message arrives.
// Every 100 ms the server sends each client its nearest peers only:
// {t:'peers', peers: [[id, [x,y,z,yaw]], ...]} — capped and range-limited, so
// per-client bandwidth is bounded no matter how many people are in the city.
// Someone who has not yet said where they stand is in nobody's list.
// Over HARD_CAP concurrent, new joiners get {t:'full'} (they run solo).
//
// Talking (docs/agent-presence/design.md, Robin 2026-12-16): anyone in the
// city may speak, as an unnamed visitor. {t:'say', text, vol} with vol quiet,
// normal or loud; the line is sent as {t:'heard', id, p, vol, text} to
// everyone within earshot of where it was said, the speaker included, and to
// nobody else, so no page ever holds words its visitor could not have heard
// (voices carry and fade: a rule of nature, not of conduct). A line that is
// not passed on says why: {t:'unheard', why}. Every line passed on is kept in
// an append-only log (TALK_LOG_DIR, one JSON line per line said, a file a
// day) and printed as `TALK {...}` for the host's logs. No addresses are
// kept: a speaker is the random id of their connection.
//
// Cameras are counted separately and admitted separately. RFL's Twitch channel
// is a continuous capture of /broadcast, and being turned away at the door on
// a busy night would empty the stands of the stream at exactly the moment they
// were worth showing. There are never many cameras, so OBSERVER_CAP is small
// and its own — a flood of them can no more fill the city than fill the room.
//
// Deploy anywhere that runs Node (Fly/Railway/render/VPS), as ONE instance:
// two instances are two rooms, and two visitors side by side in different
// rooms neither see nor hear each other. fly.toml holds it to one machine
// (its talk log volume can only be on one).
import { WebSocketServer } from 'ws';
import { randomBytes } from 'node:crypto';
import { appendFileSync, mkdirSync } from 'node:fs';
import { join } from 'node:path';

const PORT = Number(process.env.PORT || 8787);
const TICK_MS = 100;        // 10 Hz broadcast
const INTEREST_M = 60;      // ignore peers beyond this
const MAX_PEERS_SENT = 32;  // nearest-K per client
const HARD_CAP = 150;       // beyond this, joiners run solo
const OBSERVER_CAP = 8;     // broadcast cameras, admitted past HARD_CAP
const MAX_MSG = 1024;       // bytes: a position is ~60, a line said up to ~700
const EARSHOT = { quiet: 2, normal: 10, loud: 25 };   // metres a voice carries
const SAY_MAX = 160;        // characters in one line
const SAY_BURST = 3;        // lines that may come at once...
const SAY_EVERY_MS = 2000;  // ...and then one every two seconds
const TALK_LOG_DIR = process.env.TALK_LOG_DIR || '';

// One line said, as it may be passed on: control characters, zero-width and
// direction-override characters (which can make a line read as something it
// isn't) become spaces, runs of space become one, and it is cut to SAY_MAX
// characters, never inside one.
function cleanLine(text) {
  if (typeof text !== 'string') return '';
  const flat = text
    .replace(/[\u0000-\u001f\u007f-\u009f\u00ad\u200b-\u200f\u2028-\u202e\u2060-\u2069\ufeff]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  return Array.from(flat).slice(0, SAY_MAX).join('');
}

// The append-only log. A line is only ever added to the end of the day's
// file; nothing here rewrites or removes one.
function keep(line) {
  const json = JSON.stringify(line);
  console.log('TALK ' + json);
  if (!TALK_LOG_DIR) return;
  try {
    mkdirSync(TALK_LOG_DIR, { recursive: true });
    appendFileSync(join(TALK_LOG_DIR, `${line.at.slice(0, 10)}.jsonl`), json + '\n');
  } catch (e) {
    console.error('talk log not written:', e.message);
  }
}

const clients = new Map(); // ws -> {id, p:[x,y,z,yaw], dirty}
const wss = new WebSocketServer({ port: PORT });

wss.on('connection', (ws, req) => {
  // A camera declares itself in the URL so the decision can be made here, at
  // the door, rather than after its first position message.
  let observe = false;
  try { observe = new URL(req?.url || '/', 'http://x').searchParams.get('observe') === '1'; } catch { /* not a camera */ }
  const observers = [...clients.values()].filter((c) => c.observe).length;
  const full = observe ? observers >= OBSERVER_CAP : clients.size - observers >= HARD_CAP;
  if (full) {
    ws.send(JSON.stringify({ t: 'full' }));
    ws.close();
    return;
  }
  const id = randomBytes(4).toString('hex');
  clients.set(ws, { id, p: [0, 0, 0, 0], observe, placed: false, tokens: SAY_BURST, refilled: Date.now() });
  ws.send(JSON.stringify({ t: 'hi', id }));
  ws.on('message', (data) => {
    if (data.length > MAX_MSG) return;
    let msg;
    try { msg = JSON.parse(data); } catch { return; }
    if (msg.t === 'pos' && Array.isArray(msg.p) && msg.p.length === 4 &&
        msg.p.every((v) => typeof v === 'number' && Number.isFinite(v))) {
      const me = clients.get(ws);
      me.p = msg.p;
      me.placed = true;
      // A broadcast camera reports where it is looking so interest management
      // can pick the visitors near it, but it is not a citizen: nobody should
      // see an avatar standing on the pitch for the whole match. Still read
      // here so a client that predates the URL flag keeps working — but it
      // can only ever SET the flag: a camera admitted past the house cap must
      // not be able to turn itself into a citizen and put the room over it.
      if (msg.observe === true) me.observe = true;
    } else if (msg.t === 'say') {
      say(ws, clients.get(ws), msg);
    }
  });
  ws.on('close', () => clients.delete(ws));
  ws.on('error', () => clients.delete(ws));
});

// A line said: heard by everyone within earshot of the speaker, kept in the
// log. A camera is not a citizen and has no voice; a visitor who has not yet
// said where they stand has nowhere to be heard from.
function say(ws, me, msg) {
  const no = (why) => ws.send(JSON.stringify({ t: 'unheard', why }));
  if (!me || me.observe) return no('a camera has no voice');
  if (!me.placed) return no('not in the city yet');
  const text = cleanLine(msg.text);
  if (!text) return no('nothing to say');
  const vol = Object.hasOwn(EARSHOT, msg.vol) ? msg.vol : 'normal';
  const now = Date.now();
  me.tokens = Math.min(SAY_BURST, me.tokens + (now - me.refilled) / SAY_EVERY_MS);
  me.refilled = now;
  if (me.tokens < 1) return no('too fast');
  me.tokens -= 1;
  const reach = EARSHOT[vol];
  const out = JSON.stringify({ t: 'heard', id: me.id, p: me.p, vol, text });
  let heard = 0;
  for (const [ows, other] of clients) {
    if (ows.readyState !== 1 || (!other.placed && ows !== ws)) continue;
    const d = Math.hypot(other.p[0] - me.p[0], other.p[2] - me.p[2]);
    if (ows !== ws && d > reach) continue;
    ows.send(out);
    if (ows !== ws && !other.observe) heard++;
  }
  keep({ at: new Date(now).toISOString(), id: me.id, p: [+me.p[0].toFixed(1), +me.p[2].toFixed(1)], vol, text, heard });
}

// Each client gets the people near it ten times a second. An empty list is
// sent once and then not again until someone is near: the last visitor left
// in the city must still hear that the others have gone, or their page keeps
// a ghost standing (and, now people are solid, in the way).
setInterval(() => {
  if (!clients.size) return;
  const all = [...clients.entries()];
  for (const [ws, me] of all) {
    if (ws.readyState !== 1) continue;
    const peers = [];
    for (const [ows, other] of all) {
      // a camera is nobody, and someone who has not yet said where they
      // stand is nowhere (not standing at the origin, in someone's way)
      if (ows === ws || other.observe || !other.placed) continue;
      const dx = other.p[0] - me.p[0];
      const dz = other.p[2] - me.p[2];
      const d2 = dx * dx + dz * dz;
      if (d2 < INTEREST_M * INTEREST_M) peers.push([d2, other.id, other.p]);
    }
    if (!peers.length && me.toldEmpty) continue;
    me.toldEmpty = !peers.length;
    peers.sort((a, b) => a[0] - b[0]);
    ws.send(JSON.stringify({
      t: 'peers',
      peers: peers.slice(0, MAX_PEERS_SENT).map(([, pid, p]) => [pid, p]),
    }));
  }
}, TICK_MS);

console.log(`otra.city presence on :${PORT} (cap ${HARD_CAP} + ${OBSERVER_CAP} cameras, interest ${INTEREST_M} m, nearest ${MAX_PEERS_SENT}; talk log ${TALK_LOG_DIR || 'to stdout only'})`);
