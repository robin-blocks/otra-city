// Hands: building by hand on the shared lots (docs/agent-presence/design.md,
// "Building by hand"; Robin, 2026-12-17). You carry one block at a time.
//
// - Empty-handed, click a block within reach (3 m from your hands), on a pile
//   or a lot, anyone's, to pick it up. A block another sits on can't be
//   lifted, nor one that others hang from.
// - Carrying, click a block's face, or a lot's ground, within reach, and the
//   block you carry goes there. A faint block shows where it will land while
//   the pointer is over a spot it can go.
// - Further than reach, a click is a walk, as anywhere in the city.
//
// The presence server decides (server/blocks.mjs) and says what happened, in
// a line above the say box: "put a red block against a white block, on
// Shared Lot 1", or why not. Everyone sees what anyone carries, in front of
// them. All of it is the same for people and agents: an agent clicks the face
// it sees in its screenshot, and reads the line.
import * as THREE from 'three';
import { LOT_GRID, PILE_GRID, lotCellOk, pileCellOk } from './shared-lot.js';

const BLOCK = 0.5;
const HANDS_M = 1.2;          // hands above the feet, as the server measures reach
const SAID_MS = 6000;         // how long what just happened stays in the line
const HEX = { W: '#e6e3da', R: '#c8323a', K: '#24222c', G: '#8c8994', S: '#7a5233', B: '#2d62b0', N: '#3f8a4a', Y: '#ffd479' };
const NAMES = { W: 'white', R: 'red', K: 'black', G: 'grey', S: 'brown', B: 'blue', N: 'green', Y: 'lamp yellow' };

const CSS = `
#hands { margin: 0 auto; max-width: 100%; padding: 5px 10px; border-radius: 8px; pointer-events: none;
  background: rgba(10, 8, 23, .82); border: 1px solid #31234f; color: #e6e9f5;
  font: 500 12px/1.35 ui-monospace, Menlo, monospace; display: flex; gap: 8px; align-items: center; }
#hands[hidden] { display: none; }
#hands .swatch { flex: none; width: 14px; height: 14px; border-radius: 3px; border: 1px solid rgba(255,255,255,.5); }
#hands .swatch[hidden] { display: none; }
#hands.no { border-color: #ff2e88; }
`;

export function createHands({ scene, camera, player, presence, blocks }) {
  const style = document.createElement('style');
  style.textContent = CSS;
  document.head.appendChild(style);

  // The line: what you carry, and what just happened. Above the say box when
  // there is one (js/talk.js), read out to a screen reader as it changes.
  const line = document.createElement('div');
  line.id = 'hands';
  line.hidden = true;
  line.setAttribute('role', 'status');
  line.setAttribute('aria-live', 'polite');
  const swatch = document.createElement('span');
  swatch.className = 'swatch';
  const text = document.createElement('span');
  line.append(swatch, text);
  const host = document.querySelector('#talk .box');
  if (host) host.prepend(line);
  else { line.style.cssText = 'position:fixed;left:50%;transform:translateX(-50%);bottom:110px;z-index:5'; document.body.appendChild(line); }

  let reach = 3;
  let said = null;   // { text, no, until }
  presence.on('blocks', (m) => { if (Number.isFinite(m.reach)) reach = m.reach; });
  presence.on('did', (m) => { said = { text: m.said, no: false, until: performance.now() + SAID_MS }; paintLine(); });
  presence.on('undone', (m) => { said = { text: `can't ${m.act === 'take' ? 'pick that up' : 'put it there'}: ${m.why}`, no: true, until: performance.now() + SAID_MS }; paintLine(); });
  presence.on('closed', () => { said = null; paintLine(); });

  function paintLine() {
    const c = presence.holding;
    const now = performance.now();
    if (said && now > said.until) said = null;
    let msg = '';
    if (said) msg = said.text;
    else if (c) msg = `carrying a ${NAMES[c]} block: click a block's face or a lot's ground within ${reach} m to put it down`;
    const next = `${c || ''}|${msg}|${said?.no ? 1 : 0}`;
    if (line.dataset.k === next) return;
    line.dataset.k = next;
    line.hidden = !msg;
    text.textContent = msg;
    swatch.hidden = !c;
    if (c) swatch.style.background = HEX[c];
    line.classList.toggle('no', !!said?.no);
  }

  // --- where a click would act ----------------------------------------------
  const ray = new THREE.Raycaster();
  const ndc = new THREE.Vector2();
  const inv = new THREE.Matrix4();
  const local = new THREE.Vector3();
  const nrm = new THREE.Vector3();
  const toLocal = (pl, x, z) => {
    const c = Math.cos(pl.yaw || 0), s = Math.sin(pl.yaw || 0);
    const dx = x - pl.x, dz = z - pl.z;
    return { x: dx * c - dz * s, z: dx * s + dz * c };
  };
  const onPlace = (pl, lx, ly, lz) => {
    const c = Math.cos(pl.yaw || 0), s = Math.sin(pl.yaw || 0);
    return new THREE.Vector3(pl.x + lx * c + lz * s, ly, pl.z - lx * s + lz * c);
  };
  const grid = (t) => (t.kind === 'lot' ? LOT_GRID : PILE_GRID);
  const okCell = (t, x, y, z) => (t.kind === 'lot' ? lotCellOk : pileCellOk)(x, y, z);
  function centreOf(t, x, y, z) {
    const g = grid(t);
    return onPlace(t.place, -g.half + BLOCK / 2 + x * BLOCK, BLOCK / 2 + y * BLOCK, -g.half + BLOCK / 2 + z * BLOCK);
  }
  // from your hands to the nearest point of the block, as the server measures
  function reachTo(c) {
    const h = [player.pos.x, player.pos.y + HANDS_M, player.pos.z];
    let d2 = 0;
    for (const [i, v] of [[0, c.x], [1, c.y], [2, c.z]]) {
      const e = Math.max(0, Math.abs(h[i] - v) - BLOCK / 2);
      d2 += e * e;
    }
    return Math.sqrt(d2);
  }

  // What the pointer at (cx, cy) is on, and what a click there would do:
  // {act: 'take' | 'put', thing, x, y, z, centre, near} or null. `near` is
  // false when it is out of reach (a click there walks instead).
  function targetAt(cx, cy) {
    ndc.set((cx / innerWidth) * 2 - 1, -(cy / innerHeight) * 2 + 1);
    ray.setFromCamera(ndc, camera);
    ray.far = 40;
    const hit = ray.intersectObjects(player.all, false)[0];
    if (!hit) return null;
    const holding = presence.holding;
    const cell = blocks.cellAt(hit);
    if (cell) {
      const thing = blocks.thing(cell.at);
      if (!thing) return null;
      if (!holding) {
        const centre = centreOf(thing, cell.x, cell.y, cell.z);
        return { act: 'take', thing, x: cell.x, y: cell.y, z: cell.z, centre, near: reachTo(centre) <= reach,
          free: !blocks.has(cell.at, cell.x, cell.y + 1, cell.z) };
      }
      // the face hit, in the lot's (or pile's) own frame: the cell beyond it
      hit.object.getMatrixAt(hit.instanceId, inv);
      nrm.copy(hit.face.normal).transformDirection(inv);
      const yaw = thing.place.yaw || 0;
      const c = Math.cos(yaw), s = Math.sin(yaw);
      const lx = nrm.x * c - nrm.z * s, lz = nrm.x * s + nrm.z * c;
      const step = (v) => (Math.abs(v) > 0.5 ? Math.sign(v) : 0);
      const x = cell.x + step(lx), y = cell.y + step(nrm.y), z = cell.z + step(lz);
      return putAt(thing, x, y, z);
    }
    if (!holding) return null;
    // the ground of a lot or a pile: the cell on the ground there
    if (hit.point.y > 0.3) return null;
    for (const thing of blocks.things) {
      if (!thing.place) continue;
      const g = grid(thing);
      const l = toLocal(thing.place, hit.point.x, hit.point.z);
      if (Math.abs(l.x) >= g.half || Math.abs(l.z) >= g.half) continue;
      return putAt(thing, Math.floor((l.x + g.half) / BLOCK), 0, Math.floor((l.z + g.half) / BLOCK));
    }
    return null;
  }
  function putAt(thing, x, y, z) {
    if (!okCell(thing, x, y, z) || blocks.has(thing.at, x, y, z)) return null;
    if (thing.kind === 'pile' && y > 0 && !blocks.has(thing.at, x, y - 1, z)) return null;
    const centre = centreOf(thing, x, y, z);
    return { act: 'put', thing, x, y, z, centre, near: reachTo(centre) <= reach };
  }

  // --- the faint block, and the outline on a block you could pick up ----------
  const ghostMat = new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0.35, depthWrite: false, toneMapped: false });
  const ghost = new THREE.Mesh(new THREE.BoxGeometry(BLOCK, BLOCK, BLOCK), ghostMat);
  const edges = new THREE.LineSegments(new THREE.EdgesGeometry(new THREE.BoxGeometry(BLOCK * 1.04, BLOCK * 1.04, BLOCK * 1.04)),
    new THREE.LineBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0.9, toneMapped: false }));
  ghost.add(edges);
  ghost.visible = false;
  ghost.name = 'hands_ghost';
  ghost.renderOrder = 10;
  scene.add(ghost);
  let pointer = null;   // the last place the pointer was over the world
  let aimed = 0;
  function showAim(t) {
    if (!t || !t.near || (t.act === 'take' && !t.free)) { ghost.visible = false; return; }
    ghost.position.copy(t.centre);
    ghost.rotation.set(0, t.thing.place.yaw || 0, 0);
    if (t.act === 'put') {
      ghostMat.color.set(HEX[presence.holding] || '#ffffff');
      ghostMat.opacity = 0.4;
    } else {
      ghostMat.opacity = 0;   // the block is there: only its outline
    }
    ghost.visible = true;
  }

  // --- what everyone carries ------------------------------------------------
  const carryGeo = new THREE.BoxGeometry(BLOCK, BLOCK, BLOCK);
  const carryMats = {};
  const carryMat = (c) => carryMats[c] || (carryMats[c] = new THREE.MeshStandardMaterial({
    color: HEX[c], emissive: HEX[c], emissiveIntensity: c === 'Y' ? 0.8 : 0.22, roughness: 0.86 }));
  const carried = new Map();   // avatar group -> mesh
  function carry(group, c) {
    let m = carried.get(group);
    if (!c) { if (m) { group.remove(m); carried.delete(group); } return; }
    if (!m) {
      m = new THREE.Mesh(carryGeo, carryMat(c));
      m.name = 'carried_block';
      m.position.set(0, 1.0, 0.42);   // held in front of the chest
      group.add(m);
      carried.set(group, m);
    }
    if (m.userData.c !== c) { m.material = carryMat(c); m.userData.c = c; }
  }

  // --- acting -----------------------------------------------------------------
  // A click within reach of a block, or of a spot a carried block can go,
  // picks up or puts down, and is not a walk. True if it acted.
  function click(cx, cy) {
    if (!presence.connected) return false;
    const t = targetAt(cx, cy);
    if (!t || !t.near) return false;
    if (!presence.act(t.act, t.thing.at, t.x, t.y, t.z)) return false;
    ghost.visible = false;
    return true;
  }
  function hover(cx, cy) {
    pointer = { x: cx, y: cy };
    aimed = 0;
  }
  function leave() { pointer = null; ghost.visible = false; }

  function update() {
    // what you and everyone near carries, in front of them
    const groups = new Set();
    const mine = player.avatar.group;
    carry(mine, presence.holding);
    groups.add(mine);
    for (const id of presence.ids) {
      const g = presence.avatarOf(id);
      if (!g) continue;
      carry(g, presence.holdOf(id));
      groups.add(g);
    }
    for (const g of [...carried.keys()]) if (!groups.has(g)) carry(g, null);
    // where a click would act, under the pointer, ten times a second (you
    // move, and blocks come and go, while the pointer stays put)
    const now = performance.now();
    if (pointer && presence.connected && now - aimed > 100) {
      aimed = now;
      showAim(targetAt(pointer.x, pointer.y));
    } else if (!presence.connected) ghost.visible = false;
    paintLine();
  }

  return {
    update, click, hover, leave, targetAt,
    get reach() { return reach; },
    get line() { return line.hidden ? '' : text.textContent; },
    get aiming() { return ghost.visible ? { x: ghost.position.x, y: ghost.position.y, z: ghost.position.z } : null; },
  };
}
