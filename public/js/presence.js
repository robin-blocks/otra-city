// Session-based multiplayer presence — no accounts, just citizens.
// The client sends its quantized position at 10 Hz; the server returns the
// nearest peers only (interest management server-side); this module renders
// at most MAX_RENDERED of them, interpolated. If the server is unreachable
// the city simply runs solo — presence is an enhancement, never a dependency.
//
// Citizens can talk (js/talk.js draws it): `say(text, vol)` sends a line, and
// the server passes it to everyone within earshot, this page included, as a
// 'heard' message; `on('heard' | 'unheard', fn)` listens. And people are
// solid: each peer has an invisible body, `bodies`, that the visitor's walking
// collides with and plans round (js/player.js) and that a click on someone
// stops at (docs/agent-presence/design.md, "people are solid").
//
// Name tags: `wear(name)` puts on a typed name (anyone's, shown as
// unverified; '' takes it off), kept in this browser and put back on after a
// reconnect. A shop's agent opens the page with `?signed=<payload>.<sig>`
// (opts.signed) and wears the shop's name: the server checks the signature
// against the key on the shop's page and answers with a token that puts the
// name back on after a reconnect, kept for this tab only. `tagOf(id)` is
// anyone's tag, this visitor's included: {name, site?} or null.
//
// Building by hand (server/blocks.mjs): `act('take' | 'put', at, x, y, z)`
// picks up or puts down a block; the server answers 'did' or 'undone', and
// tells every page what changed ('blocks' on arriving, 'block' after).
// `holdOf(id)` is the colour of the block someone carries, or null.
import * as THREE from 'three';
import { createAvatar } from './avatar.js';

const SEND_HZ = 10;
const MAX_RENDERED = 32;
const LERP_MS = 130;

const ACCENTS = [0x47f2ff, 0xff2d95, 0xffd23e, 0x7dffa8, 0xa78bff, 0xff8c5a, 0x9fd8ff, 0xff5d8f];
// what someone in each accent is called in words, for hearing as text
const ACCENT_NAMES = ['cyan', 'pink', 'yellow', 'green', 'violet', 'orange', 'pale blue', 'rose'];
const accentIndex = (id) => Math.abs([...id].reduce((a, c) => a * 31 + c.charCodeAt(0), 7)) % ACCENTS.length;

// A peer's body for collision: a box the size of an avatar. Never in the
// scene, so never drawn, and its matrix is kept by hand.
const BODY = { w: 0.5, h: 1.7 };

// where a typed name and a signed name's token are kept between visits and
// reconnects; a name from the address (?name=) is for this tab only
const NAME_KEY = 'otra_name';
const TOKEN_KEY = 'otra_name_token';
const store = (s) => ({
  get: (k) => { try { return s().getItem(k); } catch { return null; } },
  set: (k, v) => { try { if (v == null) s().removeItem(k); else s().setItem(k, v); } catch { /* private mode */ } },
});
const local = store(() => localStorage);
const tab = store(() => sessionStorage);
const bodyGeo = new THREE.BoxGeometry(BODY.w, BODY.h, BODY.w);
const bodyMat = new THREE.MeshBasicMaterial();

/**
 * `opts.maxRendered` caps how many peers this client draws (default 32 — the
 * same number the server sends). `opts.observe` marks this client as a camera
 * rather than a citizen: it still reports a position, because that is how the
 * server decides which peers are near enough to matter, but it asks not to be
 * shown to anyone else. A server that predates the flag simply ignores it and
 * the observer appears as an ordinary visitor.
 */
export function createPresence(scene, player, urlOverride, opts = {}) {
  const maxRendered = opts.maxRendered ?? MAX_RENDERED;
  const observe = !!opts.observe;
  const peers = new Map(); // id -> {avatar, body, from, to, t0, speed, yaw}
  const bodies = [];       // every peer's body, one array kept in place
  const listeners = { heard: [], unheard: [], named: [], unnamed: [], blocks: [], block: [], did: [], undone: [], closed: [], people: [] };
  // Everyone in the city, for the maps (Robin 2026-12-18): where the server
  // last said each one stands, once a second, and where they were before,
  // so a dot glides between the two instead of jumping 3 m at a walk.
  const everyone = new Map();   // id -> { from: [x, z], to: [x, z], t0 }
  const PEOPLE_MS = 1000;       // as server/presence.mjs sends them
  const glide = (e, now) => {
    const k = Math.min(1, Math.max(0, (now - e.t0) / PEOPLE_MS));
    return [e.from[0] + (e.to[0] - e.from[0]) * k, e.from[1] + (e.to[1] - e.from[1]) * k];
  };
  const tags = new Map();  // id -> {name, site?}, for everyone in the last list
  const holds = new Map(); // id -> colour of the block they carry
  let myTag = null;
  let myHold = null;
  // The lots as they stood on arriving, and what changed before anyone was
  // listening: the city's lots are drawn after the street has loaded, and
  // the server speaks as soon as the page connects.
  let lastBlocks = null;
  const earlyChanges = [];
  // a signature from the address is good once; after it, the token
  let signedOnce = opts.signed || null;
  // a name typed here and sent, until the server answers; kept only if worn
  let asked;
  if (opts.name != null) tab.set(NAME_KEY, opts.name);
  const emit = (type, msg) => { for (const fn of listeners[type]) { try { fn(msg); } catch (e) { console.error(e); } } };
  let myId = null;
  let ws = null;
  let connected = false;
  let lastSend = 0;
  let sendBuf = '';

  const onDev = ['localhost', '127.0.0.1'].includes(location.hostname);
  const base = urlOverride ||                        // ?ws= override, for testing
    (onDev ? `ws://${location.hostname}:8787`        // local dev server
           : 'wss://otra-city-presence.fly.dev');    // production
  // A camera says so at the door. The server counts cameras separately and
  // admits them past the room's cap, so a full house never takes the
  // broadcast off the air — and it reconnects on the same terms.
  const url = observe ? `${base}${base.includes('?') ? '&' : '?'}observe=1` : base;

  function placeBody(body, at) {
    body.position.set(at.x, at.y + BODY.h / 2, at.z);
    body.updateMatrix();
    body.updateMatrixWorld();
  }

  function addPeer(id, p) {
    if (peers.has(id)) return peers.get(id);
    const accent = ACCENTS[accentIndex(id)];
    const avatar = createAvatar(accent);
    avatar.group.position.set(p[0], p[1], p[2]);
    avatar.group.rotation.y = p[3];
    scene.add(avatar.group);
    const body = new THREE.Mesh(bodyGeo, bodyMat);
    body.name = `peer:${id}`;
    body.userData.peer = id;
    body.matrixAutoUpdate = false;
    placeBody(body, avatar.group.position);
    bodies.push(body);
    const peer = { avatar, body, from: [...p], to: [...p], t0: performance.now(), speed: 0 };
    peers.set(id, peer);
    return peer;
  }

  function dropPeer(id) {
    const peer = peers.get(id);
    if (!peer) return;
    scene.remove(peer.avatar.group);
    bodies.splice(bodies.indexOf(peer.body), 1);
    peers.delete(id);
  }

  // What to wear on (re)connecting: a signature from the address once, then
  // its token; otherwise the name typed for this tab or this browser.
  function putNameOn() {
    if (observe || ws?.readyState !== 1) return;
    const token = tab.get(TOKEN_KEY);
    const typed = tab.get(NAME_KEY) ?? local.get(NAME_KEY);
    if (signedOnce) ws.send(JSON.stringify({ t: 'name', payload: signedOnce.payload, sig: signedOnce.sig }));
    else if (token) ws.send(JSON.stringify({ t: 'name', token }));
    else if (typed) ws.send(JSON.stringify({ t: 'name', name: typed }));
  }

  function connect() {
    try {
      ws = new WebSocket(url);
    } catch {
      return; // solo city
    }
    ws.onopen = () => { connected = true; };
    ws.onclose = () => {
      connected = false;
      myTag = null;
      myHold = null;   // the server puts a block carried back on a pile
      tags.clear();
      holds.clear();
      emit('closed', {});
      for (const id of [...peers.keys()]) dropPeer(id);
      everyone.clear();
      emit('people', {});
      setTimeout(connect, 5000 + Math.random() * 5000);
    };
    ws.onerror = () => ws.close();
    ws.onmessage = (ev) => {
      let msg;
      try { msg = JSON.parse(ev.data); } catch { return; }
      if (msg.t === 'peers') {
        // a tag comes once, as a third element, when it is new or changed;
        // kept for everyone listed, drawn or not, as the server keeps track
        const listed = new Set();
        for (const [id, , tag, hold] of msg.peers) {
          listed.add(id);
          if (tag !== undefined) { if (tag) tags.set(id, tag); else tags.delete(id); }
          if (hold !== undefined) { if (hold) holds.set(id, hold); else holds.delete(id); }
        }
        for (const id of [...tags.keys()]) if (!listed.has(id)) tags.delete(id);
        for (const id of [...holds.keys()]) if (!listed.has(id)) holds.delete(id);
        const seen = new Set();
        for (const [id, p] of msg.peers.slice(0, maxRendered)) {
          seen.add(id);
          const peer = addPeer(id, p);
          peer.from = [
            peer.avatar.group.position.x, peer.avatar.group.position.y,
            peer.avatar.group.position.z, peer.avatar.group.rotation.y];
          peer.to = p;
          peer.t0 = performance.now();
          peer.speed = Math.hypot(p[0] - peer.from[0], p[2] - peer.from[2]) * SEND_HZ;
        }
        for (const id of [...peers.keys()]) if (!seen.has(id)) dropPeer(id);
      } else if (msg.t === 'people' && Array.isArray(msg.people)) {
        const now = performance.now();
        const listed = new Set();
        for (const [id, x, z] of msg.people) {
          if (id === myId || !Number.isFinite(x) || !Number.isFinite(z)) continue;
          listed.add(id);
          const e = everyone.get(id);
          if (e) { e.from = glide(e, now); e.to = [x, z]; e.t0 = now; }
          else everyone.set(id, { from: [x, z], to: [x, z], t0: now });
        }
        for (const id of [...everyone.keys()]) if (!listed.has(id)) everyone.delete(id);
        emit('people', msg);
      } else if (msg.t === 'hi') {
        myId = msg.id;
        putNameOn();
      } else if (msg.t === 'heard' || msg.t === 'unheard') {
        emit(msg.t, msg);
      } else if (msg.t === 'blocks') {
        lastBlocks = msg;
        earlyChanges.length = 0;
        emit('blocks', msg);
      } else if (msg.t === 'block') {
        if (!listeners.block.length) earlyChanges.push(msg);
        emit('block', msg);
      } else if (msg.t === 'undone') {
        emit('undone', msg);
      } else if (msg.t === 'did') {
        myHold = msg.c || null;
        emit('did', msg);
      } else if (msg.t === 'named') {
        myTag = msg.name ? { name: msg.name, ...(msg.site ? { site: msg.site } : {}) } : null;
        if (msg.token) { tab.set(TOKEN_KEY, msg.token); signedOnce = null; }
        if (asked !== undefined && !msg.site) {
          // a name typed here, worn: kept in this browser, and it replaces
          // whatever this tab wore before (a shop's name included)
          asked = undefined;
          local.set(NAME_KEY, msg.name || null);
          tab.set(NAME_KEY, null);
          tab.set(TOKEN_KEY, null);
          signedOnce = null;
        }
        emit('named', msg);
      } else if (msg.t === 'unnamed') {
        // a name refused changes nothing kept; a signature or token that
        // failed is not tried again on reconnect
        if (asked !== undefined) asked = undefined;
        else if (signedOnce) signedOnce = null;
        else if (tab.get(TOKEN_KEY) && /expired/.test(msg.why)) { tab.set(TOKEN_KEY, null); putNameOn(); }
        emit('unnamed', msg);
      } else if (msg.t === 'full') {
        ws.close(); // over capacity: run solo, retry later
      }
    };
  }
  if (!opts.offline) connect();

  function update(dt, time) {
    // send own position at 10 Hz when it changed
    const now = performance.now();
    if (connected && ws.readyState === 1 && now - lastSend > 1000 / SEND_HZ) {
      const p = player.pos;
      const yaw = player.avatar.group.rotation.y;
      const buf = JSON.stringify({ t: 'pos', p: [+p.x.toFixed(2), +p.y.toFixed(2), +p.z.toFixed(2), +yaw.toFixed(2)],
        ...(observe ? { observe: true } : {}) });
      if (buf !== sendBuf) {
        ws.send(buf);
        sendBuf = buf;
      }
      lastSend = now;
    }
    // interpolate peers
    for (const peer of peers.values()) {
      const k = Math.min((now - peer.t0) / LERP_MS, 1);
      const g = peer.avatar.group;
      g.position.set(
        peer.from[0] + (peer.to[0] - peer.from[0]) * k,
        peer.from[1] + (peer.to[1] - peer.from[1]) * k,
        peer.from[2] + (peer.to[2] - peer.from[2]) * k);
      let dy = peer.to[3] - peer.from[3];
      dy = Math.atan2(Math.sin(dy), Math.cos(dy));
      g.rotation.y = peer.from[3] + dy * k;
      peer.avatar.update(dt, k < 1 ? peer.speed : 0, time);
      placeBody(peer.body, g.position);
    }
  }

  // Say a line; false if there is nobody to say it to (no server, or a
  // camera). Where it is heard is the server's business: earshot.
  function say(text, vol = 'normal') {
    if (observe || !connected || ws?.readyState !== 1) return false;
    // too long is the server's to refuse, out loud ('unheard'), never cut
    // here without a word; the slice only keeps a frame a sane size
    ws.send(JSON.stringify({ t: 'say', text: Array.from(String(text)).slice(0, 4000).join(''), vol }));
    return true;
  }

  // Pick up ('take') or put down ('put') a block: `at` is {lot: n} or
  // {pile: id}, x y z its grid cell. False if there is no server to ask.
  function act(kind, at, x, y, z) {
    if (observe || !connected || ws?.readyState !== 1) return false;
    ws.send(JSON.stringify({ t: kind, at, x, y, z }));
    return true;
  }

  // Put on a typed name ('' takes it off), here and in this browser from
  // now on, once the server has taken it. Offline, it is kept to try on
  // connecting.
  function wear(name) {
    const text = Array.from(String(name ?? '').trim()).slice(0, 400).join('');
    if (observe) return false;
    if (!connected || ws?.readyState !== 1) {
      local.set(NAME_KEY, text || null);
      tab.set(NAME_KEY, null);
      return false;
    }
    asked = text;
    ws.send(JSON.stringify({ t: 'name', name: text }));
    return true;
  }

  return {
    update,
    say,
    wear,
    act,
    // the colour of the block someone carries (this visitor included), or null
    holdOf: (id) => (id && id === myId ? myHold : holds.get(id) || null),
    get holding() { return myHold; },
    // anyone's name tag, this visitor's included
    tagOf: (id) => (id && id === myId ? myTag : tags.get(id) || null),
    get myTag() { return myTag; },
    // the people drawn here, for what goes over their heads
    get ids() { return [...peers.keys()]; },
    on(type, fn) {
      listeners[type]?.push(fn);
      if (type === 'blocks' && lastBlocks) fn(lastBlocks);
      if (type === 'block') for (const m of earlyChanges.splice(0)) fn(m);
    },
    bodies,
    get me() { return myId; },
    // a peer's avatar group, for a bubble over their head; null if not drawn
    avatarOf: (id) => peers.get(id)?.avatar.group || null,
    accentName: (id) => ACCENT_NAMES[accentIndex(id)],
    accentOf: (id) => ACCENTS[accentIndex(id)],
    get count() { return peers.size; },
    // Everyone else in the city, for the maps: [{ id, x, z, colour }]. Someone
    // near you is where the server last said (10 a second: not their body,
    // which stands still while the map is up and the city is not drawn);
    // anyone else glides between the once-a-second places it sends.
    people(now = performance.now()) {
      const out = [];
      for (const [id, e] of everyone) {
        const to = peers.get(id)?.to;
        const [x, z] = to ? [to[0], to[2]] : glide(e, now);
        out.push({ id, x, z, colour: `#${ACCENTS[accentIndex(id)].toString(16).padStart(6, '0')}` });
      }
      return out;
    },
    get maxRendered() { return maxRendered; },
    get connected() { return connected; },
    // Live peer positions, for the systems that should react to any visitor
    // rather than only to the one at this keyboard (doors, today).
    get positions() { return [...peers.values()].map((p) => p.avatar.group.position); },
  };
}
