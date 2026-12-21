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
// Everyone on the maps (Robin 2026-12-18): once a second, while anyone has
// moved, every page but a camera's is sent where everyone in the city
// stands, to the nearest 0.1 m: {t:'people', people: [[id, x, z], ...]},
// the page itself among them (it leaves itself out). A page has it from
// the moment it connects, before its visitor is anywhere, so the map you
// arrive on shows the city's people. Cameras and the not yet placed are in
// nobody's list. It ends principle 4's "no list of where everyone is" for
// the maps (docs/agent-presence/design.md).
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
// Name tags (Robin 2026-12-16): a listed shop's agent proves itself with the
// key the shop publishes for the shared lot (lib/site-key.mjs) and wears the
// shop's name; anyone else may type a name, which everyone is shown as
// unverified and which may not be a shop's name. {t:'name', name} types one
// ('' takes it off); {t:'name', payload, sig} signs one, where payload is the
// JSON text of {site, ts, for:'presence'}: within ten minutes of the clock,
// and good once. The answer is {t:'named', name, site?, token?} or
// {t:'unnamed', why}; a token puts the signed name back on after a
// reconnect, {t:'name', token}, for TOKEN_MS. A peer's tag rides in the
// peers list as a third element, [id, p, tag], only when it is new to that
// client or has changed: {name, site?}, or null for none.
//
// Building by hand (Robin 2026-12-17, server/blocks.mjs): the shared lots'
// blocks and the block piles beside them live here, because this server
// knows where everybody stands. A page arriving gets them all,
// {t:'blocks', reach, lots, piles}; {t:'take', at:{lot:n}|{pile:id}, x, y, z}
// picks one up and {t:'put', at, x, y, z} puts the one carried down. The
// answer is {t:'did', act, c, said} or {t:'undone', act, why}, and every page
// is told what changed, {t:'block', changes:[{at, x, y, z, c}], by}, c null
// for a block gone. What someone carries rides in the peers list as a fourth
// element beside their tag, a colour or null, sent when either changes.
// Everything as it stands is also served read-only over HTTP, GET /lots,
// for the city's API (api/lot.mjs). LOT_DIR keeps the lots and their
// append-only history.
// The highest logo blocks (Robin 2026-12-18), each shop once, for the
// homepage: `highest: [{slug, name, lot, x, y, z, m, since}]` in {t:'blocks'}
// and in {t:'block'} when it changes. Beside it, the shops with the most
// logo blocks on the lots (Robin 2026-12-19), for the notice in Central
// Plaza: `most: [{slug, name, count, lots, since}]`, sent the same way.
// The weekly challenge (lib/challenge.mjs) goes the same way: `challenge:
// {starts, ends, standings, winners}`, standings as `highest`, this week's
// blocks only.
// Logo blocks (Robin 2026-12-18): every shop's logo block on the pavement
// outside it is in the same messages, at {shop: slug}, cell (0, 0, 0), code
// "@slug"; {t:'blocks'} carries `shops: [{slug, name, x, z, yaw, blocks,
// restock_at}]`, and is sent to everyone again when the city's plot index
// moves a place. A logo block put back on its shop's spot when the shop has
// one out already goes into the shop: 'did' with change null.
//
// Everything is kept, so any moment can be played back (Robin 2026-12-17,
// server/record.mjs): who came and went, where they stood and faced, and the
// names they wore, in RECORD_DIR, beside what was said and what was built.
// GET /record lists the days kept and GET /record/<day> serves one as JSON
// lines, to anyone: a replay is for everyone to watch.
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
import { createServer } from 'node:http';
import { createBuilding } from './blocks.mjs';
import { createRecorder, serveRecord } from './record.mjs';
import { appendFileSync, mkdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { findKeys, signedBy, fetchPage } from '../lib/site-key.mjs';
import { apexHost } from '../lib/submitter-host.mjs';

const PORT = Number(process.env.PORT || 8787);
const TICK_MS = 100;        // 10 Hz broadcast
const INTEREST_M = 60;      // ignore peers beyond this
const MAX_PEERS_SENT = 32;  // nearest-K per client
const PEOPLE_MS = 1000;     // everyone, for the maps: this often, while anyone moves
const HARD_CAP = 150;       // beyond this, joiners run solo
const OBSERVER_CAP = 8;     // broadcast cameras, admitted past HARD_CAP
const MAX_MSG = 1024;       // bytes: a position is ~60, a line said up to ~700
const EARSHOT = { quiet: 2, normal: 10, loud: 25 };   // metres a voice carries
// characters in one line. Longer is refused, never cut: cut lines lost their
// ends without a word, questions among them (walk test 4, at 160).
const SAY_MAX = 480;
const SAY_BURST = 3;        // lines that may come at once...
const SAY_EVERY_MS = 2000;  // ...and then one every two seconds
const TALK_LOG_DIR = process.env.TALK_LOG_DIR || '';
const LOT_DIR = process.env.LOT_DIR || '';
const RECORD_DIR = process.env.RECORD_DIR || '';
const NAME_MAX = 24;          // characters in a typed name
const NAME_BURST = 3;         // names that may come at once...
const NAME_EVERY_MS = 10000;  // ...and then one every ten seconds
// the city's listings, for shops' names and the pages their keys are on
const SITES_URL = process.env.SITES_URL || 'https://otra.city/plots/index.json';
const SITES_EVERY_MS = 10 * 60e3;
const CLOCK_MS = 10 * 60e3;   // a signed name's ts must be this close to the clock
const KEY_TTL_MS = 24 * 3600e3;
const REREAD_MS = 2 * 60e3;   // the least time between two reads of one site's page
const TOKEN_MS = 12 * 3600e3; // how long a signed name can be put back on

// One line said, as it may be passed on: control characters, zero-width and
// direction-override characters (which can make a line read as something it
// isn't) become spaces, runs of space become one. Cut to `max` characters,
// never inside one; a caller that must not cut asks for Infinity and checks
// the length itself.
function cleanLine(text, max = SAY_MAX) {
  if (typeof text !== 'string') return '';
  const flat = text
    .replace(/[\u0000-\u001f\u007f-\u009f\u00ad\u200b-\u200f\u2028-\u202e\u2060-\u2069\ufeff]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  return Array.from(flat).slice(0, max).join('').trim();
}

// A name folded for comparing: letters and digits only, any case, accents
// off. "Sleepzly", "sleep zly" and "SLEEPZLY ✓" are one name.
const fold = (s) => String(s).normalize('NFKD').toLowerCase().replace(/[^\p{L}\p{N}]/gu, '');

// --- The city's listings --------------------------------------------------------
// Which shops there are, what each is called and where its page is: read
// from the city's plot index now and every ten minutes. If it cannot be read
// the last list stands (at first: none, so nothing can be signed for yet).
let sites = new Map();               // slug -> { name, url, listed }
let shopNames = new Set();           // folded names and slugs no typed name may be
async function readSites() {
  try {
    const text = /^https?:/.test(SITES_URL)
      ? await (await fetch(SITES_URL, { headers: { 'user-agent': 'otra-city-presence/1.0' } })).text()
      : readFileSync(SITES_URL, 'utf8');
    const next = new Map();
    const names = new Set([fold('otra.city')]);
    for (const l of JSON.parse(text).lots || []) {
      if (!l.slug) continue;
      names.add(fold(l.slug));
      if (l.name) names.add(fold(l.name));
      if (l.url) next.set(l.slug, { name: l.name || l.slug, url: l.url, listed: apexHost(l.url) !== 'otra.city' });
    }
    if (next.size) { sites = next; shopNames = names; }
    // the lots' places and the shops' logo blocks: when a place changes
    // (the first read after a start, a shop new to the city or gone from
    // it) every page is sent everything again
    const placed = building.setPlaces(JSON.parse(text).lots || []);
    if (placed.moved) tellEveryone();
    else tellAll(placed.changes);
  } catch (e) {
    console.error('listings not read:', e.message);
  }
}

// --- Signed names ---------------------------------------------------------------
// Keys found on a site's page, kept a day; the page read again at most once
// every two minutes whatever arrives, so a bad signature can't make the city
// fetch somebody's page over and over (as the shared lot does).
const keyCache = new Map();          // site -> { read, keys: Map(key -> read) }
const usedSigs = new Map();          // signature -> when, for twice the clock window
const tokens = new Map();            // token -> { site, until }

async function keyFits(site, url, payload, sig, now) {
  const fail = (why) => ({ ok: false, why });
  const how = `put <meta name="otra-city-lot-key" content="ed25519:<your public key as hex>"> on ${url} and sign with the matching private key`;
  const c = keyCache.get(site);
  const fresh = c ? [...c.keys].filter(([, at]) => now - at < KEY_TTL_MS).map(([k]) => k) : [];
  if (fresh.some((k) => signedBy(payload, sig, k))) return { ok: true };
  if (c && now - c.read < REREAD_MS) {
    return fail(fresh.length ? `the signature does not match the key ${url} publishes`
      : `${url} published no key when the city last read it; it reads the page again two minutes after that: ${how}`);
  }
  keyCache.set(site, { read: now, keys: c?.keys || new Map() });   // one read in flight
  const page = await fetchPage(url, { agent: 'otra-city-presence/1.0' });
  const keys = page.ok ? findKeys(page.html) : [];
  keyCache.set(site, { read: now, keys: new Map(keys.map((k) => [k, now])) });
  if (!page.ok) return fail(`${page.detail}; the city reads your page to find your public key: ${how}`);
  if (!keys.length) return fail(`${url} does not publish a key yet: ${how}`);
  return keys.some((k) => signedBy(payload, sig, k)) ? { ok: true } : fail(`the signature does not match the key ${url} publishes`);
}

async function signedName(payload, sig, now) {
  const fail = (why) => ({ ok: false, why });
  if (typeof payload !== 'string' || typeof sig !== 'string' || !/^[0-9a-f]{128}$/i.test(sig)) {
    return fail('`payload` is the JSON text you signed and `sig` its Ed25519 signature, 128 hex characters');
  }
  let p;
  try { p = JSON.parse(payload); } catch { return fail('payload is not valid JSON'); }
  if (!p || typeof p !== 'object' || p.for !== 'presence') return fail('payload is the JSON text of {site, ts, for: "presence"}');
  const ts = Date.parse(p.ts);
  if (!Number.isFinite(ts) || Math.abs(now - ts) > CLOCK_MS) {
    return fail(`payload.ts must be the current time within ten minutes; the city's clock reads ${new Date(now).toISOString()}`);
  }
  const site = typeof p.site === 'string' ? p.site.toLowerCase() : '';
  const s = sites.get(site);
  if (!s) return fail(`"${p.site}" is not a site listed in the city`);
  if (!s.listed) return fail(`${site} is one of the city's own plots`);
  sig = sig.toLowerCase();
  for (const [k, at] of usedSigs) if (now - at > 2 * CLOCK_MS) usedSigs.delete(k);
  if (usedSigs.has(sig)) return fail('that signature has been used: a signed name works once, so sign again');
  usedSigs.set(sig, now);
  const fits = await keyFits(site, s.url, payload, sig, now);
  return fits.ok ? { ok: true, site, name: s.name } : fits;
}

// Put on, change or take off a name. Typed names are anyone's; a shop's name
// only with the shop's signature (or the token that signature earned).
async function wear(ws, me, msg) {
  const no = (why) => { if (ws.readyState === 1) ws.send(JSON.stringify({ t: 'unnamed', why })); };
  if (!me || me.observe) return no('a camera wears no name');
  const now = Date.now();
  me.nameTokens = Math.min(NAME_BURST, me.nameTokens + (now - me.nameRefilled) / NAME_EVERY_MS);
  me.nameRefilled = now;
  if (me.nameTokens < 1) return no('too fast');
  me.nameTokens -= 1;
  let tag = null;
  let token = null;
  if (typeof msg.token === 'string') {
    const t = tokens.get(msg.token);
    if (!t || t.until < now || !sites.get(t.site)) { tokens.delete(msg.token); return no('that name has expired: sign again'); }
    tag = { name: sites.get(t.site).name, site: t.site };
  } else if (msg.payload !== undefined || msg.sig !== undefined) {
    const r = await signedName(msg.payload, msg.sig, now);
    if (!r.ok) return no(r.why);
    tag = { name: r.name, site: r.site };
    for (const [k, t] of tokens) if (t.until < now) tokens.delete(k);
    token = randomBytes(16).toString('hex');
    tokens.set(token, { site: r.site, until: now + TOKEN_MS });
  } else {
    // a tick is how a shop's signed name looks, so a typed one wears none
    const name = cleanLine(String(msg.name ?? '').replace(/[\u2611\u2705\u2713\u2714\u{1F5F8}]/gu, ''), Infinity);
    if (Array.from(name).length > NAME_MAX) return no(`too long: a name is at most ${NAME_MAX} characters`);
    if (name && shopNames.has(fold(name))) {
      return no(`"${name}" is a shop's name; a shop's agent wears it by signing with the shop's key`);
    }
    if (name) tag = { name };
  }
  if (!clients.has(ws)) return;      // gone while its page was read
  me.tag = tag;
  me.tagVer += 1;
  record.named(me);
  ws.send(JSON.stringify({ t: 'named', name: tag?.name ?? null, ...(tag?.site ? { site: tag.site } : {}), ...(token ? { token } : {}) }));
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
const building = createBuilding({ dir: LOT_DIR });
const record = createRecorder({
  dir: RECORD_DIR,
  people: () => [...clients.values()],
  world: () => {
    const s = building.snapshot();
    return { lots: s.lots.map(({ n, blocks }) => ({ n, blocks })), piles: s.piles.map(({ id, blocks }) => ({ id, blocks })),
      shops: s.shops.map(({ slug, blocks }) => ({ slug, blocks })) };
  },
});
const RECORD_DIRS = { record: RECORD_DIR, build: LOT_DIR ? join(LOT_DIR, 'history') : '', talk: TALK_LOG_DIR };
// GET /lots: the lots and piles as they stand, read-only, for the city's API.
// Anything else over plain HTTP is not for this server.
const http = createServer((req, res) => {
  if (req.method === 'GET' && (req.url === '/lots' || req.url.startsWith('/lots?'))) {
    res.writeHead(200, { 'content-type': 'application/json', 'access-control-allow-origin': '*', 'cache-control': 'no-store' });
    res.end(JSON.stringify({ at: new Date().toISOString(), ...building.snapshot() }));
    return;
  }
  if (req.method === 'GET' && /^\/record(\/|\?|$)/.test(req.url)) {
    serveRecord(req, res, RECORD_DIRS).catch((e) => { console.error('record:', e.message); res.destroy(); });
    return;
  }
  res.writeHead(404, { 'content-type': 'text/plain' });
  res.end('otra.city presence: connect over WebSocket; GET /lots for the shared lots; GET /record for everything kept\n');
});
const wss = new WebSocketServer({ server: http });
http.listen(PORT);

// Everyone in the city is told what changed on a lot or a pile, and the
// rankings of logo blocks (the highest, the most, the week's challenge) when they have changed with it.
const ranked = { highest: JSON.stringify(building.highest()), most: JSON.stringify(building.most()),
  challenge: JSON.stringify(building.challenge()) };
function rankings() {
  const now = { highest: building.highest(), most: building.most(), challenge: building.challenge() };
  const out = {};
  for (const k of Object.keys(now)) {
    const said = JSON.stringify(now[k]);
    if (said !== ranked[k]) out[k] = now[k];
    ranked[k] = said;
  }
  return out;
}
function tellAll(changes, by) {
  if (!changes.length) return;
  const out = JSON.stringify({ t: 'block', changes, ...(by ? { by } : {}), ...rankings() });
  for (const [ows] of clients) if (ows.readyState === 1) ows.send(out);
}
building.onRefill((changes) => tellAll(changes));
// A week of the challenge ends whether or not anyone moves a block: everyone
// here is told within the minute.
setInterval(() => {
  const out = rankings();
  if (!Object.keys(out).length) return;
  const said = JSON.stringify({ t: 'block', changes: [], ...out });
  for (const [ows] of clients) if (ows.readyState === 1) ows.send(said);
}, 30e3).unref();
// Everything again, to every page: places came or moved.
function tellEveryone() {
  const out = JSON.stringify({ t: 'blocks', ...building.snapshot() });
  for (const [ows] of clients) if (ows.readyState === 1) ows.send(out);
}
function act(ws, me, msg) {
  const kind = msg.t;
  const r = kind === 'take' ? building.take(me, msg) : building.put(me, msg, [...clients.values()]);
  if (!r.ok) { ws.send(JSON.stringify({ t: 'undone', act: kind, why: r.why })); return; }
  me.tagVer += 1;          // what they carry changed: tell those near
  ws.send(JSON.stringify({ t: 'did', act: kind, c: me.hold || null, said: r.said, change: r.change }));
  if (r.change) tellAll([r.change], me.id);   // none for a logo block taken back into its shop
}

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
  clients.set(ws, { id, p: [0, 0, 0, 0], observe, placed: false, tokens: SAY_BURST, refilled: Date.now(),
    tag: null, tagVer: 0, told: new Map(), nameTokens: NAME_BURST, nameRefilled: Date.now() });
  ws.send(JSON.stringify({ t: 'hi', id }));
  ws.send(JSON.stringify({ t: 'blocks', ...building.snapshot() }));
  if (!observe && peopleMsg) ws.send(peopleMsg);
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
      record.seen(me);
    } else if (msg.t === 'say') {
      say(ws, clients.get(ws), msg);
    } else if (msg.t === 'name') {
      wear(ws, clients.get(ws), msg).catch((e) => console.error('name:', e.message));
    } else if (msg.t === 'take' || msg.t === 'put') {
      act(ws, clients.get(ws), msg);
    }
  });
  // Someone leaving with a block in their hands: it goes back on a pile.
  const leave = () => {
    const me = clients.get(ws);
    if (!me) return;
    clients.delete(ws);
    const back = building.letGo(me);
    if (back) tellAll([back], me.id);
    record.gone(me);
  };
  ws.on('close', leave);
  ws.on('error', leave);
});

// A line said: heard by everyone within earshot of the speaker, kept in the
// log. A camera is not a citizen and has no voice; a visitor who has not yet
// said where they stand has nowhere to be heard from.
function say(ws, me, msg) {
  const no = (why) => ws.send(JSON.stringify({ t: 'unheard', why }));
  if (!me || me.observe) return no('a camera has no voice');
  if (!me.placed) return no('not in the city yet');
  const text = cleanLine(msg.text, Infinity);
  if (!text) return no('nothing to say');
  if (Array.from(text).length > SAY_MAX) return no(`too long: a line is at most ${SAY_MAX} characters`);
  const vol = Object.hasOwn(EARSHOT, msg.vol) ? msg.vol : 'normal';
  const now = Date.now();
  me.tokens = Math.min(SAY_BURST, me.tokens + (now - me.refilled) / SAY_EVERY_MS);
  me.refilled = now;
  if (me.tokens < 1) return no('too fast');
  me.tokens -= 1;
  const reach = EARSHOT[vol];
  const who = me.tag ? { name: me.tag.name, ...(me.tag.site ? { site: me.tag.site } : {}) } : {};
  const out = JSON.stringify({ t: 'heard', id: me.id, p: me.p, vol, text, ...who });
  let heard = 0;
  for (const [ows, other] of clients) {
    if (ows.readyState !== 1 || (!other.placed && ows !== ws)) continue;
    const d = Math.hypot(other.p[0] - me.p[0], other.p[2] - me.p[2]);
    if (ows !== ws && d > reach) continue;
    ows.send(out);
    if (ows !== ws && !other.observe) heard++;
  }
  keep({ at: new Date(now).toISOString(), id: me.id, ...who, p: [+me.p[0].toFixed(1), +me.p[2].toFixed(1)], vol, text, heard });
}

// Each client gets the people near it ten times a second. An empty list is
// sent once and then not again until someone is near: the last visitor left
// in the city must still hear that the others have gone, or their page keeps
// a ghost standing (and, now people are solid, in the way). Someone's name
// tag goes with them only when this client has not been told it yet: when
// they come near, and when it changes.
// Everyone, for the maps: one message for every page, sent only when it
// differs from the last (someone moved, came or went); a page that connects
// is sent the last one straight away.
let peopleMsg = null;
const tenth = (v) => Math.round(v * 10) / 10;
setInterval(() => {
  const people = [];
  for (const c of clients.values()) if (c.placed && !c.observe) people.push([c.id, tenth(c.p[0]), tenth(c.p[2])]);
  const msg = JSON.stringify({ t: 'people', people });
  if (msg === peopleMsg) return;
  peopleMsg = msg;
  for (const [ws, c] of clients) if (ws.readyState === 1 && !c.observe) ws.send(msg);
}, PEOPLE_MS);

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
      if (d2 < INTEREST_M * INTEREST_M) peers.push([d2, other]);
    }
    if (!peers.length && me.toldEmpty) continue;
    me.toldEmpty = !peers.length;
    peers.sort((a, b) => a[0] - b[0]);
    const near = peers.slice(0, MAX_PEERS_SENT);
    const list = near.map(([, other]) => {
      if (me.told.get(other.id) === other.tagVer) return [other.id, other.p];
      me.told.set(other.id, other.tagVer);
      return [other.id, other.p, other.tag, other.hold || null];
    });
    // forget what was told about anyone no longer in the list, so they are
    // told again when they come back
    if (me.told.size > near.length) {
      const ids = new Set(near.map(([, other]) => other.id));
      for (const id of me.told.keys()) if (!ids.has(id)) me.told.delete(id);
    }
    ws.send(JSON.stringify({ t: 'peers', peers: list }));
  }
}, TICK_MS);

readSites().then(() => console.log(`listings: ${sites.size} sites from ${SITES_URL}`));
setInterval(readSites, SITES_EVERY_MS);

console.log(`otra.city presence on :${PORT} (cap ${HARD_CAP} + ${OBSERVER_CAP} cameras, interest ${INTEREST_M} m, nearest ${MAX_PEERS_SENT}; talk log ${TALK_LOG_DIR || 'to stdout only'}; lots ${LOT_DIR || 'in memory only'}; record ${RECORD_DIR || 'not kept'})`);
// Fly stops the machine with a signal: the lots as they stand are written first.
// Everyone still here leaves the record as they go.
for (const sig of ['SIGTERM', 'SIGINT']) process.on(sig, () => { building.flush(); record.close(); process.exit(0); });
