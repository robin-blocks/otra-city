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
  const listeners = { heard: [], unheard: [] };
  const emit = (type, msg) => { for (const fn of listeners[type]) { try { fn(msg); } catch (e) { console.error(e); } } };
  let myId = null;
  let ws = null;
  let connected = false;
  let lastSend = 0;
  let sendBuf = '';

  const local = ['localhost', '127.0.0.1'].includes(location.hostname);
  const base = urlOverride ||                        // ?ws= override, for testing
    (local ? `ws://${location.hostname}:8787`        // local dev server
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

  function connect() {
    try {
      ws = new WebSocket(url);
    } catch {
      return; // solo city
    }
    ws.onopen = () => { connected = true; };
    ws.onclose = () => {
      connected = false;
      for (const id of [...peers.keys()]) dropPeer(id);
      setTimeout(connect, 5000 + Math.random() * 5000);
    };
    ws.onerror = () => ws.close();
    ws.onmessage = (ev) => {
      let msg;
      try { msg = JSON.parse(ev.data); } catch { return; }
      if (msg.t === 'peers') {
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
      } else if (msg.t === 'hi') {
        myId = msg.id;
      } else if (msg.t === 'heard' || msg.t === 'unheard') {
        emit(msg.t, msg);
      } else if (msg.t === 'full') {
        ws.close(); // over capacity: run solo, retry later
      }
    };
  }
  connect();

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
    ws.send(JSON.stringify({ t: 'say', text: Array.from(String(text)).slice(0, 160).join(''), vol }));
    return true;
  }

  return {
    update,
    say,
    on(type, fn) { listeners[type]?.push(fn); },
    bodies,
    get me() { return myId; },
    // a peer's avatar group, for a bubble over their head; null if not drawn
    avatarOf: (id) => peers.get(id)?.avatar.group || null,
    accentName: (id) => ACCENT_NAMES[accentIndex(id)],
    accentOf: (id) => ACCENTS[accentIndex(id)],
    get count() { return peers.size; },
    get maxRendered() { return maxRendered; },
    get connected() { return connected; },
    // Live peer positions, for the systems that should react to any visitor
    // rather than only to the one at this keyboard (doors, today).
    get positions() { return [...peers.values()].map((p) => p.avatar.group.position); },
  };
}
