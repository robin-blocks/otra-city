// Marks: a small number on each thing in view that you can act on, the
// design's last sense (docs/agent-presence/design.md, Senses): the people near
// you, the shop doors, the shared lots and the block piles within one walk's
// reach. Click a mark to walk there: beside a person, at talking distance,
// turned to them; outside a door, turned to it; to a pile, or onto a lot's
// street edge, turned to it. Single blocks get no mark: you place and pick up
// by clicking a block's face (js/hands.js). A mark says only what can be seen there: the name someone
// wears or the colour they wear, the name on a shop's sign. A lot you stand on
// and a pile you stand by have none: you're there, and in walk test 5 the
// lot's label sat over the top of the tower being built on it.
//
// Off unless asked for, by the marks button beside the mute button or by
// ?marks=1 in the address (an agent opening the city), and then kept on in
// this browser. They are for anyone who wants them, people as much as agents:
// the same controls for both (design principle 5).
//
// A thing keeps its number while it is in view and for a few seconds after,
// so an agent that looks, thinks and then clicks "3" still reaches what was 3
// when it looked; a new thing takes the lowest number free. Nothing out of
// sight is marked: a wall between the camera and a thing hides its mark, as
// it hides a name tag (js/talk.js), and nothing beyond one walk is marked.
import * as THREE from 'three';
import { lotToWorld } from './city-map.mjs';
import { whereFrom } from './talk.js';

const CHECK_EVERY_MS = 200;   // what is in view and in sight, asked this often
const KEEP_NUMBER_MS = 4000;  // a number stays with its thing this long out of view
const TALKING_M = 1.3;        // a walk to a person stops this far from them
const DOOR_Z = 4.62;          // a plot's door, lot-local (index.html)
const DOOR_OUT_M = 1.6;       // a walk to a door stops this far in front of it; it opens at 2.4
const BODY_MID = 0.95;        // m above the feet: a person's mark sits under their name tag
const DOOR_MID = 1.15;
const NUMBER_HALF = 11;       // px from a mark's left edge to the middle of its number
const GAP = 4;               // px between marks that would overlap
const KEY = 'otra_marks';
const TICK = '✓';

const CSS = `
#marks { position: fixed; inset: 0; pointer-events: none; z-index: 3; overflow: hidden; display: none; }
body.marks-on #marks { display: block; }
#marks .mark { position: absolute; left: 0; top: 0; pointer-events: auto; cursor: pointer; margin: 0;
  display: flex; align-items: center; gap: 6px; height: 24px; padding: 0 9px 0 2px; border-radius: 999px;
  background: rgba(10, 8, 23, .86); border: 1.5px solid var(--c, #2fe0f8); color: #e6e9f5;
  font: 600 12px/1 ui-monospace, Menlo, monospace; white-space: nowrap; }
#marks .mark .n { display: inline-grid; place-items: center; min-width: 18px; height: 18px; padding: 0 2px; box-sizing: border-box;
  border-radius: 999px; background: var(--c, #2fe0f8); color: #0a0817; font-weight: 800; }
#marks .mark.person { padding-right: 2px; }
#marks .mark[hidden] { display: none; }
#marks .mark .what { max-width: 150px; overflow: hidden; text-overflow: ellipsis; }
#marks .mark:hover, #marks .mark:focus-visible { background: #1a1433; outline: none; }
#marksbtn { position: fixed; z-index: 5; right: 12px; bottom: 60px; height: 32px; padding: 0 12px; border-radius: 999px;
  background: rgba(10, 8, 23, .72); border: 1px solid #31234f; color: #cfd3e8; cursor: pointer;
  font: 600 12px/1 ui-monospace, Menlo, monospace; }
#marksbtn[aria-pressed="true"] { color: #0a0817; background: #2fe0f8; border-color: #2fe0f8; }
body.embed #marksbtn { display: none; }
@media (pointer: coarse) {
  /* a phone's minimap sits above the mute button: the marks button goes beside it */
  #marksbtn { right: calc(60px + env(safe-area-inset-right)); bottom: calc(16px + env(safe-area-inset-bottom)); }
}
`;

export function createMarks({ player, camera, presence, world, manifest, doors, walkTo, blocks = null }) {
  const style = document.createElement('style');
  style.textContent = CSS;
  document.head.appendChild(style);

  const layer = document.createElement('div');
  layer.id = 'marks';
  layer.setAttribute('role', 'group');
  layer.setAttribute('aria-label', 'marks: what you can act on in view; click one to walk there');
  document.body.appendChild(layer);
  const btn = document.createElement('button');
  btn.id = 'marksbtn';
  btn.type = 'button';
  btn.textContent = 'marks';
  btn.title = 'marks: a number on each person, door, block pile and lot you can walk to';
  document.body.appendChild(btn);

  const local = {
    get: () => { try { return localStorage.getItem(KEY); } catch { return null; } },
    set: (v) => { try { localStorage.setItem(KEY, v); } catch { /* private mode */ } },
  };
  const asked = new URLSearchParams(location.search).get('marks');
  let on = asked === '1' ? true : asked === '0' ? false : local.get() === '1';
  function set(v) {
    on = !!v;
    local.set(on ? '1' : '0');
    btn.setAttribute('aria-pressed', String(on));
    document.body.classList.toggle('marks-on', on);
    if (!on) for (const m of marks.values()) m.el.hidden = true;
    checked = 0;
  }
  btn.addEventListener('click', () => set(!on));

  // --- what could be marked ---------------------------------------------------
  // Shops with a door, each with where its mark sits, where a walk to it ends
  // and the way it faces there. Read from the doors the city put up, so a
  // shop whose door hasn't loaded yet has no mark yet.
  const shops = (manifest?.lots || []).map((p) => ({ p, lot: world.lotById(p.lot) })).filter((s) => s.lot);
  function doorsNear(out) {
    for (const { p, lot } of shops) {
      if (!doors.at(p.slug)) continue;
      const stand = lotToWorld(lot, 0, DOOR_Z + DOOR_OUT_M);
      if (Math.hypot(stand.x - player.pos.x, stand.z - player.pos.z) > player.reach) continue;
      const at = lotToWorld(lot, 0, DOOR_Z + 0.3);
      out.push({
        key: `door:${p.slug}`, kind: 'door', label: p.name, what: `${p.name}, its door`,
        anchor: () => tmp.set(at.x, DOOR_MID, at.z),
        stand: () => ({ x: stand.x, z: stand.z, face: lot.yaw + Math.PI }),
      });
    }
  }
  function peopleNear(out) {
    for (const id of presence.ids) {
      const g = presence.avatarOf(id);
      if (!g || Math.hypot(g.position.x - player.pos.x, g.position.z - player.pos.z) > player.reach + TALKING_M) continue;
      const tag = presence.tagOf(id);
      const label = tag ? (tag.site ? `${tag.name} ${TICK}` : `${tag.name} (unverified)`) : `a visitor in ${presence.accentName(id)}`;
      out.push({
        key: `person:${id}`, kind: 'person', label, what: label, id,
        anchor: () => tmp.set(g.position.x, g.position.y + BODY_MID, g.position.z),
        // beside them on your side, turned to them; worked out when you point,
        // from where they stand then
        stand: () => {
          const dx = player.pos.x - g.position.x, dz = player.pos.z - g.position.z;
          const d = Math.hypot(dx, dz) || 1;
          const x = g.position.x + (dx / d) * TALKING_M, z = g.position.z + (dz / d) * TALKING_M;
          return { x, z, face: Math.atan2(g.position.x - x, g.position.z - z) };
        },
      });
    }
  }

  // The shared lots and the block piles (js/shared-lot.js): a lot's mark on
  // the middle of its street edge, a walk to it ending just inside, turned
  // in; a pile's on its top, a walk to it ending beside it on the street side.
  // None for the lot you're on (or on the pavement in front of), nor the pile
  // you're beside.
  const onPlace = (pl, lx, ly, lz) => {
    const c = Math.cos(pl.yaw || 0), s = Math.sin(pl.yaw || 0);
    return { x: pl.x + lx * c + lz * s, y: ly, z: pl.z - lx * s + lz * c };
  };
  const fromPlace = (pl, x, z) => {
    const c = Math.cos(pl.yaw || 0), s = Math.sin(pl.yaw || 0);
    const dx = x - pl.x, dz = z - pl.z;
    return { x: dx * c - dz * s, z: dx * s + dz * c };
  };
  const LOT_HALF = 5, PAVEMENT_M = 2.5, BY_PILE_M = 3.5;
  function buildNear(out) {
    for (const t of blocks?.things || []) {
      const pl = t.place;
      if (!pl) continue;
      if (t.kind === 'lot') {
        const me = fromPlace(pl, player.pos.x, player.pos.z);
        if (Math.abs(me.x) < LOT_HALF + 0.5 && me.z > -LOT_HALF - 0.5 && me.z < LOT_HALF + PAVEMENT_M) continue;
        const stand = onPlace(pl, 0, 0, 4.2);
        if (Math.hypot(stand.x - player.pos.x, stand.z - player.pos.z) > player.reach) continue;
        const a = onPlace(pl, 0, 0.8, 5);
        const name = `Shared Lot ${t.at.lot}`;
        out.push({
          key: `lot:${t.at.lot}`, kind: 'lot', label: name, what: `${name}, built by hand`,
          anchor: () => tmp.set(a.x, a.y, a.z),
          stand: () => ({ x: stand.x, z: stand.z, face: (pl.yaw || 0) + Math.PI }),
        });
      } else {
        // the side nearer the street: the piles stand either side of it
        const side = pl.z > 0 ? -1 : 1;
        const sx = pl.x, sz = pl.z + side * 2.4;
        if (Math.hypot(pl.x - player.pos.x, pl.z - player.pos.z) < BY_PILE_M) continue;
        if (Math.hypot(sx - player.pos.x, sz - player.pos.z) > player.reach) continue;
        out.push({
          key: `pile:${t.at.pile}`, kind: 'pile', label: 'block pile', what: t.name || 'a block pile',
          anchor: () => tmp.set(pl.x, 1.9, pl.z),
          stand: () => ({ x: sx, z: sz, face: Math.atan2(pl.x - sx, pl.z - sz) }),
        });
      }
    }
  }

  // --- in view and in sight ---------------------------------------------------
  const tmp = new THREE.Vector3();
  const ndc = new THREE.Vector3();
  const ray = new THREE.Raycaster();
  const toIt = new THREE.Vector3();
  function inView(p) {
    ndc.copy(p).project(camera);
    return ndc.z < 1 && Math.abs(ndc.x) < 0.98 && Math.abs(ndc.y) < 0.98;
  }
  function inSight(p) {
    toIt.subVectors(p, camera.position);
    const far = toIt.length();
    ray.set(camera.position, toIt.divideScalar(far || 1));
    ray.far = Math.max(0, far - 0.3);
    return !ray.intersectObjects(player.all, false).length;
  }

  // --- numbers ----------------------------------------------------------------
  const marks = new Map();   // key -> { n, el, seenAt, shown, thing }
  function lowestFree() {
    const used = new Set([...marks.values()].map((m) => m.n));
    let n = 1;
    while (used.has(n)) n++;
    return n;
  }
  function markFor(thing, now) {
    let m = marks.get(thing.key);
    if (!m) {
      const el = document.createElement('button');
      el.type = 'button';
      el.className = `mark ${thing.kind}`;
      el.hidden = true;
      el.addEventListener('click', (e) => {
        e.stopPropagation();
        const s = m.thing.stand();
        walkTo(s.x, s.z, { face: s.face });
      });
      el.addEventListener('pointerdown', (e) => e.stopPropagation());
      layer.appendChild(el);
      m = { n: lowestFree(), el, seenAt: now, shown: false, thing, text: '' };
      marks.set(thing.key, m);
    }
    m.thing = thing;
    m.seenAt = now;
    return m;
  }
  function paint(m) {
    const t = m.thing;
    const text = `${m.n}|${t.label}`;
    if (text !== m.text) {
      m.text = text;
      m.el.replaceChildren();
      const n = document.createElement('span');
      n.className = 'n';
      n.textContent = String(m.n);
      m.el.appendChild(n);
      // a person's name is on the tag over their head already
      if (t.kind !== 'person') {
        const w = document.createElement('span');
        w.className = 'what';
        w.textContent = t.label;
        m.el.appendChild(w);
      }
      m.el.style.setProperty('--c', t.kind === 'door' ? '#2fe0f8' : t.kind === 'person'
        ? `#${presence.accentOf(t.id).toString(16).padStart(6, '0')}` : '#ffd479');
    }
  }

  let checked = 0;
  function check(now) {
    const found = [];
    peopleNear(found);
    doorsNear(found);
    buildNear(found);
    const seen = new Set();
    for (const t of found) {
      const p = t.anchor();
      if (!inView(p) || !inSight(p)) continue;
      markFor(t, now);
      seen.add(t.key);
    }
    for (const [key, m] of marks) {
      m.shown = seen.has(key);
      if (!m.shown && now - m.seenAt > KEEP_NUMBER_MS) { m.el.remove(); marks.delete(key); }
    }
  }

  // Two marks that would overlap on screen (two people side by side, far
  // off) sit side by side instead, the nearer where it belongs and the other
  // moved along to its right; and none runs off the side of the screen.
  function place(placing) {
    placing.sort((a, b) => a.cd - b.cd);
    for (const q of placing) { q.w = q.m.el.offsetWidth; q.h = q.m.el.offsetHeight; q.left = q.x - NUMBER_HALF; }
    const done = [];
    for (const q of placing) {
      for (let tries = 0; tries < 8; tries++) {
        const hit = done.find((o) => q.left < o.left + o.w + GAP && o.left < q.left + q.w + GAP && Math.abs(o.y - q.y) < (o.h + q.h) / 2);
        if (!hit) break;
        q.left = hit.left + hit.w + GAP;
      }
      q.left = Math.max(GAP, Math.min(innerWidth - q.w - GAP, q.left));
      done.push(q);
      q.m.el.style.transform = `translate(${q.left.toFixed(1)}px, ${(q.y - q.h / 2).toFixed(1)}px)`;
    }
  }

  function update() {
    if (!on) return;
    const now = performance.now();
    if (now - checked >= CHECK_EVERY_MS) { checked = now; check(now); }
    const placing = [];
    for (const m of marks.values()) {
      if (!m.shown) { m.el.hidden = true; continue; }
      const p = m.thing.anchor();
      const cd = p.distanceTo(camera.position);
      const said = `${m.n}: ${m.thing.what}, ${whereFrom(player, camera, [p.x, p.y, p.z])}`;
      ndc.copy(p).project(camera);
      if (ndc.z >= 1) { m.el.hidden = true; continue; }
      paint(m);
      m.el.hidden = false;
      if (m.el.getAttribute('aria-label') !== said) m.el.setAttribute('aria-label', said);
      placing.push({ m, cd, x: ((ndc.x + 1) / 2) * innerWidth, y: ((1 - ndc.y) / 2) * innerHeight });
    }
    place(placing);
  }

  set(on);
  return {
    update,
    set,
    get on() { return on; },
    // what is marked now, as the page shows it: for checks and agents' tooling
    get list() {
      return [...marks.values()].filter((m) => m.shown && !m.el.hidden).sort((a, b) => a.n - b.n)
        .map((m) => ({ n: m.n, kind: m.thing.kind, label: m.thing.label, said: m.el.getAttribute('aria-label') }));
    },
  };
}
