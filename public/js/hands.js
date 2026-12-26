// Hands: building by hand on the shared lots (docs/agent-presence/design.md,
// "Building by hand"; Robin, 2026-12-17). You carry one block at a time.
//
// - Empty-handed, click a block within reach (3 m from your hands), on a pile
//   or a lot, anyone's, to pick it up. A block another sits on can't be
//   lifted, nor one that others hang from.
// - Carrying, click a block's face, or a lot's ground, within reach, and the
//   block you carry goes there. A faint block shows where it will land while
//   the pointer is over a spot it can go.
// - Further than reach, a click on a block, or on a spot a carried block
//   could go, walks you to within reach of it: a step short and to one side,
//   so your own back doesn't hide it from the camera. The camera keeps the
//   heading it had when you clicked, through the walk and after it: the
//   picture you clicked in, nearer. The line says you're walking closer, then
//   that you're close enough, and the block (or the spot) is outlined until
//   you click again or walk off. A click there now picks it up or puts it
//   down. Walk test 5 (docs/agent-presence/walk-test-5.md) found the 3 m
//   couldn't be judged from a picture: 11 clicks meant to build walked
//   instead, with no word why, and one walked up on top of the block it meant
//   to build on.
// - Carrying, the top third of a block's side puts the block on top of it
//   (when there's room), the rest of the side puts it against that side.
//   From eye level a block's top is a sliver: in the third Christmas tree
//   run an agent aiming at the top of a stack hit its front face nearly
//   every time.
// - A shift-click is always a walk (a run), never building: the way to step
//   about on a lot with a block in your hands.
// - Pointing at a block (a mouse, not a touch) names it in the line, "a grey
//   block: click to pick it up": colours are hard to tell apart at night.
//
// The presence server decides (server/blocks.mjs) and says what happened, in
// a line above the say box: "put a red block against a white block, on
// Shared Lot 1", or why not. In first person your own block appears in a slot.
// Other visitors still see it in your hands. An agent clicks the face it
// sees in its screenshot and reads the same line.
//
// Logo blocks (js/logo-blocks.js; Robin, 2026-12-18) are blocks like any
// other, with three differences: one never goes on a pile; carried to its
// own shop's spot on the pavement it goes back (into the shop, when the shop
// has one out already); and pointing at one shows the shop's card, with a
// link to its site and a walk to its door. The line names it: "a Sleepzly
// logo block: click to pick it up".
import * as THREE from 'three';
import { SIDE, sideCellOk } from './build-spaces.mjs';
import { LOT_GRID, PILE_GRID, SHOP_GRID, lotCellOk, pileCellOk, shopCellOk } from './shared-lot.js';
import { createLogoCard, isLogo, slugOf } from './logo-blocks.js';

const BLOCK = 0.5;
const HANDS_M = 1.2;          // hands above the feet, as the server measures reach
const SAID_MS = 6000;         // how long what just happened stays in the line
const SAID_FIRST_MS = 250;    // unless you point somewhere new after this
const TOP_BAND = 1 / 3;       // of a block's side, from its top: puts on top
const HOVER_MS = 50;          // the most often pointing works out where a click would act
const HEX = { W: '#e6e3da', R: '#c8323a', K: '#24222c', G: '#8c8994', S: '#7a5233', B: '#2d62b0', N: '#3f8a4a', Y: '#ffd479' };
const NAMES = { W: 'white', R: 'red', K: 'black', G: 'grey', S: 'brown', B: 'blue', N: 'green', Y: 'lamp yellow' };
// A lot's cell, in the grid the guide and the lot API use (x left to right
// as seen from the street, y up, z from the back to the street edge). The
// Christmas tree run (docs/agent-presence/tree-run-1.md) had a plan in cells
// and no way to tell, before a click or after it, which cell was meant.
const cellWords = (at, x, y, z) => (typeof at?.lot === 'string' ? `Building space ${at.lot.slice(5)}, x ${x}, y ${y}, z ${z}` : at && at.lot != null ? `Shared Lot ${at.lot}, x ${x}, y ${y}, z ${z}` : '');
const inCell = (at, x, y, z) => { const w = cellWords(at, x, y, z); return w ? ` (${w})` : ''; };

const CSS = `
#hands { margin: 0 auto; max-width: 100%; padding: 5px 10px; border-radius: 8px; pointer-events: none;
  background: rgba(10, 8, 23, .82); border: 1px solid #31234f; color: #e6e9f5;
  font: 500 12px/1.35 ui-monospace, Menlo, monospace; display: flex; gap: 8px; align-items: center; }
#hands[hidden] { display: none; }
#hands .swatch { flex: none; width: 14px; height: 14px; border-radius: 3px; border: 1px solid rgba(255,255,255,.5); }
#hands .swatch[hidden] { display: none; }
#hands.inventory { padding: 6px 12px 6px 6px; gap: 12px; }
#hands.inventory .swatch {
  width: 32px; height: 32px; margin: 3px; border: 3px solid #151126;
  border-radius: 2px; outline: 2px solid #2fe0f8;
  box-shadow: inset 0 3px rgba(255,255,255,.24), inset -4px -5px rgba(0,0,0,.23);
}
#hands.no { border-color: #ff2e88; }
`;

// `walk(x, z, {face})` walks the body to a spot as a mark does (index.html),
// true if it set off. `seeThrough` is what else hides a block from the camera
// besides what you bump into: the info boards and the like (index.html's
// interactables).
// `logos` is js/logo-blocks.js's; `visit(slug)` counts a shop's link
// followed from its card, `walkToShop(slug)` walks to its door (true if it
// set off).
export function createHands({ scene, camera, player, presence, blocks, walk = null, seeThrough = () => [],
  logos = null, visit = () => {}, walkToShop = () => false }) {
  // what a block is called, with its article, and its colour
  const nameOf = (c) => (isLogo(c) ? (logos ? logos.nameOf(c) : 'logo') : NAMES[c] || '');
  const aName = (c) => { const n = nameOf(c); return `${/^[aeiou]/i.test(n) ? 'an' : 'a'} ${n}`.trim(); };
  const hexOf = (c) => (isLogo(c) ? (logos ? logos.hex(c) : '#8c8994') : HEX[c]);
  const shopName = (slug) => logos?.info(slug)?.name || slug;
  const card = logos ? createLogoCard({ logos, visit, walk: walkToShop }) : null;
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
  let said = null;      // { text, no, until }: what just happened
  let reaching = null;  // a block (or a spot) clicked from too far: see reachFor
  let hovered = '';     // what the pointer is on, in words
  let movedAt = 0;          // when the pointer last moved to somewhere new
  presence.on('blocks', (m) => { if (Number.isFinite(m.reach)) reach = m.reach; });
  presence.on('did', (m) => {
    const ch = m.change;
    const cell = ch?.at?.lot != null ? `, at x ${ch.x}, y ${ch.y}, z ${ch.z}` : '';
    said = { text: `${m.said}${cell}`, no: false, at: performance.now(), until: performance.now() + SAID_MS };
    paintLine();
  });
  presence.on('undone', (m) => { said = { text: `can't ${m.act === 'take' ? 'pick that up' : 'put it there'}: ${m.why}`, no: true, at: performance.now(), until: performance.now() + SAID_MS }; paintLine(); });
  presence.on('closed', () => { said = null; reaching = null; paintLine(); });

  function paintLine() {
    const c = presence.holding;
    const now = performance.now();
    if (said && now > said.until) said = null;
    let msg = '', no = false;
    // what just happened, unless you have since pointed at somewhere new:
    // then what a click there would do (straight after picking up, the
    // words for where it would go matter more than what you picked up).
    // Pointing somewhere new also takes over from the words for what you
    // walked to: in the third tree run, pointing at a block that couldn't
    // be picked up still said "close enough: click the outlined block", about
    // another block, and read as the line lagging behind the pointer.
    const inventory = !!c && player.firstPerson;
    const pointedSince = hovered && said && movedAt - said.at > SAID_FIRST_MS;
    if (said && !pointedSince) ({ text: msg, no } = said);
    else if (hovered) msg = hovered;
    else if (reaching?.text) ({ text: msg, no } = reaching);
    else if (inventory) msg = `${nameOf(c)} block`;
    else if (c && isLogo(c)) msg = `carrying ${aName(c)} block: build on its mint grid or a shared lot within ${reach} m, or click its spot to put it back; shift-click to walk`;
    else if (c) msg = `carrying a ${NAMES[c]} block: click a block's face or a lot's ground within ${reach} m to put it down, or shift-click to walk`;
    const next = `${inventory}|${c || ''}|${msg}|${no ? 1 : 0}`;
    if (line.dataset.k === next) return;
    line.dataset.k = next;
    line.hidden = !msg;
    text.textContent = msg;
    line.classList.toggle('inventory', inventory);
    swatch.hidden = !c;
    if (inventory) {
      swatch.setAttribute('role', 'img');
      swatch.setAttribute('aria-label', `Holding ${aName(c)} block`);
    } else {
      swatch.removeAttribute('role');
      swatch.removeAttribute('aria-label');
    }
    if (c) swatch.style.background = isLogo(c) && logos ? `${hexOf(c)} center / cover url(${logos.swatch(slugOf(c))})` : hexOf(c);
    line.classList.toggle('no', !!no);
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
  const grid = (t) => (t.kind === 'side' ? SIDE : t.kind === 'lot' ? LOT_GRID : t.kind === 'shop' ? SHOP_GRID : PILE_GRID);
  // `t` is what a click from too far walked you to (reachFor), there now
  const isReach = (t) => !!(t && reaching?.act === t.act && !reaching.walking &&
    reaching.x === t.x && reaching.y === t.y && reaching.z === t.z &&
    reaching.at.lot === t.thing.at.lot && reaching.at.pile === t.thing.at.pile);
  const okCell = (t, x, y, z) => (t.kind === 'side' ? sideCellOk : t.kind === 'lot' ? lotCellOk : t.kind === 'shop' ? shopCellOk : pileCellOk)(x, y, z);
  function centreOf(t, x, y, z) {
    const g = grid(t);
    return onPlace(t.place, -g.half + BLOCK / 2 + x * BLOCK, (g.y || 0) + BLOCK / 2 + y * BLOCK, -(g.halfDepth ?? g.half) + BLOCK / 2 + z * BLOCK);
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
    const holding = presence.holding;
    // The faint block for what you walked to ("close enough: click the faint
    // block") is where a click puts the block, wherever on it you click:
    // through its middle the ray can pass over the block it would sit on and
    // land on the ground beyond. Only that one: a faint block that shows what
    // the pointer is on moves with the pointer. When every faint block held
    // on to the pointer, it hid what stood behind it: carrying, a pointer
    // moved up the lot from the street read z 17 and then z 13, never 14 to
    // 16, as the faint block at 17 covered them (the third tree run, which
    // built its tree at z 13 for it); and one against a block's front covered
    // the whole front, so the pointer never reached the block's top.
    if (shown?.act === 'put' && ghost.visible && holding && isReach(shown)) {
      const g = ray.intersectObject(ghost, false)[0];
      if (g && (!hit || g.distance <= hit.distance + 1e-3)) {
        const t = putAt(shown.thing, shown.x, shown.y, shown.z);
        if (t) return t;
      }
    }
    if (!hit) return null;
    const cell = blocks.cellAt(hit);
    if (cell) {
      const thing = blocks.thing(cell.at);
      if (!thing) return null;
      const under = blocks.colourAt(cell.at, cell.x, cell.y, cell.z);
      if (!holding) {
        const centre = centreOf(thing, cell.x, cell.y, cell.z);
        return { act: 'take', thing, x: cell.x, y: cell.y, z: cell.z, centre, near: reachTo(centre) <= reach,
          free: !blocks.has(cell.at, cell.x, cell.y + 1, cell.z), c: under, under };
      }
      // carrying: a shop's spot takes its own logo block back, and nothing else
      if (thing.kind === 'shop') return withUnder(homeAt(thing), under);
      // the face hit, in the lot's (or pile's) own frame: the cell beyond it
      hit.object.getMatrixAt(hit.instanceId, inv);
      nrm.copy(hit.face.normal).transformDirection(inv);
      const yaw = thing.place.yaw || 0;
      const c = Math.cos(yaw), s = Math.sin(yaw);
      const lx = nrm.x * c - nrm.z * s, lz = nrm.x * s + nrm.z * c;
      const step = (v) => (Math.abs(v) > 0.5 ? Math.sign(v) : 0);
      // the top third of a side is the top: from eye level a block's top is
      // a few pixels, and its side all the rest
      if (Math.abs(nrm.y) < 0.5 && hit.point.y - (grid(thing).y || 0) - cell.y * BLOCK > BLOCK * (1 - TOP_BAND)) {
        const onTop = putAt(thing, cell.x, cell.y + 1, cell.z);
        if (onTop) return withUnder(onTop, under);
      }
      const x = cell.x + step(lx), y = cell.y + step(nrm.y), z = cell.z + step(lz);
      return withUnder(putAt(thing, x, y, z), under);
    }
    if (!holding) return null;
    // a logo block, pointed on the pavement at its shop's spot: back home
    if (isLogo(holding)) {
      const sh = blocks.thing({ shop: slugOf(holding) });
      if (sh?.place && hit.point.y < 1 && Math.hypot(hit.point.x - sh.place.x, hit.point.z - sh.place.z) < 0.47) return homeAt(sh);
    }
    // the ground of a lot or a pile: the cell on the ground there
    if (hit.point.y > SIDE.y + 1e-4) return null;
    for (const thing of blocks.things) {
      if (!thing.place || thing.kind === 'shop') continue;
      const g = grid(thing);
      const l = toLocal(thing.place, hit.point.x, hit.point.z);
      if (Math.abs(l.x) >= g.half || Math.abs(l.z) >= (g.halfDepth ?? g.half)) continue;
      return putAt(thing, Math.floor((l.x + g.half) / BLOCK), 0, Math.floor((l.z + (g.halfDepth ?? g.half)) / BLOCK));
    }
    return null;
  }
  const withUnder = (t, under) => (t && under ? { ...t, under } : t);
  // the logo block you carry, back on its own shop's spot: a block there
  // already, and it goes into the shop
  function homeAt(thing) {
    if (!thing?.place || presence.holding !== `@${thing.at.shop}`) return null;
    const centre = centreOf(thing, 0, 0, 0);
    return { act: 'put', thing, x: 0, y: 0, z: 0, centre, near: reachTo(centre) <= reach, home: true,
      full: blocks.has(thing.at, 0, 0, 0) };
  }
  function putAt(thing, x, y, z) {
    if (thing.kind === 'shop') return homeAt(thing);
    if (thing.kind === 'pile' && isLogo(presence.holding)) return null;   // a logo block never goes on a pile
    if (!okCell(thing, x, y, z) || blocks.has(thing.at, x, y, z)) return null;
    if (thing.kind === 'pile' && y > 0 && !blocks.has(thing.at, x, y - 1, z)) return null;
    const centre = centreOf(thing, x, y, z);
    return { act: 'put', thing, x, y, z, centre, near: reachTo(centre) <= reach, against: restsOn(thing, x, y, z) };
  }
  // what a block put at (x, y, z) would rest on, as the server will say it
  // after (server/blocks.mjs): the ground, the block below, else one beside
  function restsOn(thing, x, y, z) {
    if (y === 0) return { how: 'ground' };
    const at = thing.at;
    const below = blocks.colourAt(at, x, y - 1, z);
    if (below) return { how: 'on', c: below };
    for (const [dx, dy, dz] of [[1, 0, 0], [-1, 0, 0], [0, 0, 1], [0, 0, -1], [0, 1, 0]]) {
      const c = blocks.colourAt(at, x + dx, y + dy, z + dz);
      if (c) return { how: 'against', c };
    }
    return null;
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
  let pointerFresh = false;   // moved since the last click: a click's own spot shows nothing new
  let aimed = 0;
  let shown = null;   // the target the faint block (or the outline) is on
  function showAim(t) {
    if (!t || !t.near || (t.act === 'take' && !t.free)) { ghost.visible = false; shown = null; return; }
    shown = t;
    ghost.position.copy(t.centre);
    const over = t.act === 'take' || (t.home && t.full);
    ghost.scale.setScalar(over ? 1.06 : 1);   // over a block, not in its faces
    ghost.rotation.set(0, t.thing.place.yaw || 0, 0);
    if (t.act === 'put' && !over) {
      ghostMat.color.set(hexOf(presence.holding) || '#ffffff');
      ghostMat.opacity = 0.4;
    } else {
      // the block is there: its outline, and a faint white over it, which
      // still shows from the ten metres back an arrival puts the camera
      ghostMat.color.set('#ffffff');
      ghostMat.opacity = 0.22;
    }
    ghost.visible = true;
    // where it is now, for a ray before the next frame draws it (targetAt)
    ghost.updateMatrixWorld(true);
  }

  // --- what everyone carries ------------------------------------------------
  const carryGeo = new THREE.BoxGeometry(BLOCK, BLOCK, BLOCK);
  const carryMats = {};
  const carryMat = (c) => carryMats[c] || (carryMats[c] = new THREE.MeshStandardMaterial({
    color: HEX[c], emissive: HEX[c], emissiveIntensity: c === 'Y' ? 0.8 : 0.22, roughness: 0.86 }));
  const carried = new Map();   // avatar group -> mesh
  const one = new THREE.Matrix4();
  function carryMesh(c) {
    if (!isLogo(c) || !logos) return new THREE.Mesh(carryGeo, carryMat(c));
    // a logo block in someone's hands reads its shop's tile, as on a lot
    const m = new THREE.InstancedMesh(logos.geometryFor([slugOf(c)], BLOCK), logos.material, 1);
    m.setMatrixAt(0, one);
    m.computeBoundingSphere();
    m.userData.ownGeometry = true;
    return m;
  }
  function carry(group, c) {
    let m = carried.get(group);
    if (m && m.userData.c !== c && (isLogo(c) || isLogo(m.userData.c) || !c)) {
      group.remove(m);
      if (m.userData.ownGeometry) m.geometry.dispose();
      carried.delete(group);
      m = null;
    }
    if (!c) return;
    if (!m) {
      m = carryMesh(c);
      m.name = 'carried_block';
      m.position.set(0, 1.0, 0.42);   // held in front of the chest
      m.userData.c = c;
      group.add(m);
      carried.set(group, m);
    }
    if (m.userData.c !== c) { m.material = carryMat(c); m.userData.c = c; }
  }

  // --- acting -----------------------------------------------------------------
  // A click within reach of a block, or of a spot a carried block can go,
  // picks up or puts down. Further off, it walks you within reach of it.
  // True if it did either; false and the page walks to where you clicked.
  function click(cx, cy) {
    // where it acts first: the faint block for what you walked to catches
    // the click, and forgetting it would let the click fall through
    const t = presence.connected ? targetAt(cx, cy) : null;
    forget();
    if (!t) return false;
    if (!t.near) return reachFor(t);
    if (!presence.act(t.act, t.thing.at, t.x, t.y, t.z)) return false;
    ghost.visible = false;
    return true;
  }
  // a click that isn't building's (a shift-click is a walk): what you were
  // reaching for, and the pointer's place, are over
  function forget() {
    reaching = null;
    pointerFresh = false;
    hovered = '';
  }
  // The pointer moved: the line says what a click there would do now, in
  // the pointer's own event, not at the next frame. The third tree run's
  // pane drew 2 frames a second, and the line answered a pointer move 1-2 s
  // later, so its agent hovered twice and waited before every read. (The
  // page hands this the pointer's raw moves where the browser has them:
  // an ordinary move also waits for the next frame.) At most every HOVER_MS,
  // and the last move always counts.
  let aimSoon = null;
  function hover(cx, cy, turned = false) {
    if (turned || !pointer || Math.hypot(cx - pointer.x, cy - pointer.y) > 2) { pointerFresh = true; movedAt = performance.now(); }
    pointer = { x: cx, y: cy };
    if (aimSoon || !presence.connected) return;
    const wait = HOVER_MS - (performance.now() - aimed);
    if (wait <= 0) aim();
    else aimSoon = setTimeout(() => { aimSoon = null; if (pointer && presence.connected) aim(); }, wait);
  }
  function leave() { pointer = null; pointerFresh = false; hovered = ''; ghost.visible = false; clearTimeout(aimSoon); aimSoon = null; }

  // Where to stand to reach `t`: a step short of it, a little to one side,
  // turned to it, where the camera behind you will see it. Straight in front
  // of you, your own back hides it; and from where the camera looks,
  // something else may (in walk test 5, the lot's own board and posts stood
  // between the camera and the block pile). So the way the camera looks
  // first, then from further round, until one is clear of blocks at body
  // height and in full view; else the one with the most of it in view.
  //
  // The way the camera looks, not the way you came: the picture after the
  // walk is the one you clicked in, nearer. In the third tree run the walk
  // turned to the way you came, from the pile beside the lot along the
  // tree's row: the tree, clicked from the front, was then seen edge on,
  // and the next click, on where the faint block had been, walked off down
  // the street. Its agent spent most of 40 minutes turning back.
  const STAND_BACK = 1.0, STAND_ASIDE = 0.85;
  const TURNS = [0, 0.6, -0.6, 1.2, -1.2, 1.9, -1.9, Math.PI];
  const eye = new THREE.Vector3(), aimAt = new THREE.Vector3(), dir = new THREE.Vector3(), at = new THREE.Vector3();
  const across = new THREE.Vector3();
  function standFor(t) {
    const T = t.centre;
    camera.getWorldDirection(local);
    let vx = local.x, vz = local.z;
    let d = Math.hypot(vx, vz);
    if (d < 0.05) {   // looking straight down: the way from you to it
      vx = T.x - player.pos.x; vz = T.z - player.pos.z; d = Math.hypot(vx, vz) || 1;
    }
    vx /= d; vz /= d;
    let best = null;
    for (const turn of TURNS) {
      const c = Math.cos(turn), s = Math.sin(turn);
      const ux = vx * c - vz * s, uz = vx * s + vz * c;   // the way you'd come in
      for (const side of [1, -1]) {
        const x = T.x - ux * STAND_BACK + side * uz * STAND_ASIDE;
        const z = T.z - uz * STAND_BACK - side * ux * STAND_ASIDE;
        if (blockedAt(x, z) || (player.inBounds && !player.inBounds(x, z))) continue;
        const spot = { x, z, face: Math.atan2(ux, uz) };
        const seen = seenFrom(spot, ux, uz, T);
        if (seen === SIGHTS.length) return spot;
        if (!best || seen > best.seen) best = { spot, seen };
      }
    }
    return best ? best.spot : { x: T.x - vx * 1.3, z: T.z - vz * 1.3, face: Math.atan2(vx, vz) };
  }
  // How much of the block at T the camera would see, behind you at `spot`
  // facing (ux, uz) at its usual height and distance: of lines to its middle
  // and to four points near its corners, how many reach it with nothing of
  // the city in the way (a thin post can hide half a block) and not through
  // your own figure.
  const SIGHTS = [[0, 0], [0.18, 0.18], [-0.18, 0.18], [0.18, -0.18], [-0.18, -0.18]];
  function seenFrom(spot, ux, uz, T) {
    const y = player.pos.y;
    const dy = Math.max(-0.95, Math.min(0.95, player.camDir.y));
    const h = Math.sqrt(1 - dy * dy);
    const back = Math.min(player.camWant || 4.6, 12);
    const boards = seeThrough();
    eye.set(spot.x - ux * h * back, y + 1.15 + dy * back, spot.z - uz * h * back);
    across.set(uz, 0, -ux);
    let seen = 0;
    for (const [a, b] of SIGHTS) {
      aimAt.set(T.x, T.y + b, T.z).addScaledVector(across, a);
      dir.subVectors(aimAt, eye);
      const dist = dir.length();
      dir.divideScalar(dist);
      ray.set(eye, dir);
      ray.far = dist;
      const hit = ray.intersectObjects(player.all, false)[0];
      const board = ray.intersectObjects(boards, true)[0];
      ray.far = 40;
      if ((hit && hit.distance < dist - 0.45) || (board && board.distance < dist - 0.45)) continue;
      let body = false;
      for (let k = 1; k < 20 && !body; k++) {
        at.copy(eye).addScaledVector(dir, (dist * k) / 20);
        body = at.y < y + 1.85 && Math.hypot(at.x - spot.x, at.z - spot.z) < 0.45;
      }
      if (!body) seen++;
    }
    return seen;
  }
  // a block at body height on a lot or a pile at (x, z); one on the ground
  // with nothing on it is a step up, not in the way
  function blockedAt(x, z) {
    for (const thing of blocks.things) {
      if (!thing.place) continue;
      const g = grid(thing);
      const l = toLocal(thing.place, x, z);
      if (Math.abs(l.x) >= g.half + 0.3 || Math.abs(l.z) >= (g.halfDepth ?? g.half) + 0.3) continue;
      for (const [ox, oz] of [[0, 0], [0.3, 0], [-0.3, 0], [0, 0.3], [0, -0.3]]) {
        const cx = Math.floor((l.x + ox + g.half) / BLOCK), cz = Math.floor((l.z + oz + (g.halfDepth ?? g.half)) / BLOCK);
        for (let y = 1; y <= 3; y++) if (blocks.has(thing.at, cx, y, cz)) return true;
      }
    }
    return false;
  }

  // A click on a block, or on a spot a carried block could go, from further
  // than reach: walk to within reach of it, and keep it in mind (`reaching`)
  // to say how that went and outline it, until the next click or you walk off.
  function reachFor(t) {
    if (!walk) return false;
    const c = t.act === 'take' ? t.c : presence.holding;
    const where = t.home ? `${shopName(t.thing.at.shop)}'s spot outside the shop`
      : (t.act === 'take' ? `the ${nameOf(c)} block`.replace('  ', ' ') : `where the ${nameOf(c)} block would go`) + inCell(t.thing.at, t.x, t.y, t.z);
    const s = standFor(t);
    said = null;
    // steady: the camera turns to that heading at once (none at all, when
    // the first way in was clear) and holds it, rather than looking along
    // the way and back
    if (!walk(s.x, s.z, { face: s.face, steady: true })) {
      reaching = { text: `${where} is out of reach (${reach} m), and too far to walk to in one go`, no: true, end: { x: player.pos.x, z: player.pos.z } };
      paintLine();
      return true;
    }
    const goal = player.goal;
    reaching = {
      act: t.act, at: t.thing.at, x: t.x, y: t.y, z: t.z, c, where,
      walking: !!goal, end: goal ? goalEnd(goal) : { x: player.pos.x, z: player.pos.z },
      text: `out of reach (${reach} m): walking closer to ${where}`, no: false,
    };
    if (!goal) judge();
    paintLine();
    return true;
  }
  const goalEnd = (g) => {
    const e = g.aim || g.path?.[g.path.length - 1] || g;
    return { x: e.x, z: e.z };
  };
  // What became of the thing reached for, now the walk is over: in reach,
  // still not, or gone. Its target, for the outline, when it's there.
  function judge() {
    const r = reaching;
    const thing = blocks.thing(r.at);
    if (r.act === 'put' && presence.holding !== r.c) { reaching = null; return null; }
    if (!thing) { reaching = null; return null; }
    let t;
    if (r.act === 'take') {
      if (!blocks.has(r.at, r.x, r.y, r.z)) {
        Object.assign(r, { text: `${r.where} isn't there any more: someone took it`, no: true });
        return null;
      }
      const centre = centreOf(thing, r.x, r.y, r.z);
      t = { act: 'take', thing, x: r.x, y: r.y, z: r.z, centre, near: reachTo(centre) <= reach,
        free: !blocks.has(r.at, r.x, r.y + 1, r.z), c: r.c };
    } else {
      t = r.at.shop != null ? homeAt(thing) : putAt(thing, r.x, r.y, r.z);
      if (!t) {
        Object.assign(r, { text: `${r.where} has been filled`, no: true });
        return null;
      }
    }
    if (!t.near) {
      Object.assign(r, { text: `couldn't get within ${reach} m of ${r.where} from here`, no: true });
      return null;
    }
    if (t.act === 'take' && !t.free) Object.assign(r, { text: `close enough, but ${r.where} has another on top of it`, no: true });
    else if (t.act === 'take') Object.assign(r, { text: `close enough: click the outlined ${nameOf(r.c)} block${inCell(r.at, r.x, r.y, r.z)} to pick it up`, no: false });
    else if (t.home) Object.assign(r, { text: `close enough: click ${t.full ? 'the outlined block' : 'the faint block'} to put the ${nameOf(r.c)} block back`, no: false });
    else Object.assign(r, { text: `close enough: click the faint block to put the ${nameOf(r.c)} block there${inCell(r.at, r.x, r.y, r.z)}`, no: false });
    return t;
  }
  // what the pointer is on, in words: a block's colour can't be read at
  // night, whether it's in reach can't be read at all, and with a block in
  // your hands, which face the faint block is against can be hard to tell
  function describe(t) {
    if (!t) return '';
    const cell = inCell(t.thing.at, t.x, t.y, t.z);
    if (t.act === 'take') {
      const name = `${aName(t.c)} block`.replace('  ', ' ') + cell + (t.thing.kind === 'shop' ? ' outside its shop' : '');
      if (!t.near) return `${name}, out of reach: a click walks you closer`;
      return t.free ? `${name}: click to pick it up` : `${name}, with another on top of it`;
    }
    if (t.thing.kind === 'side' && isLogo(presence.holding) && slugOf(presence.holding) !== t.thing.slug) {
      return 'Use this plot’s logo or a pile block here. Take your logo to its own plot or a shared lot.';
    }
    const block = `the ${nameOf(presence.holding)} block`.replace('  ', ' ');
    if (t.home) {
      const shop = shopName(t.thing.at.shop);
      const what = t.full ? `${block} back into ${shop} (it has one out)` : `${block} back outside ${shop}`;
      return t.near ? `click to put ${what}` : `out of reach: a click walks you closer to put ${what}`;
    }
    const a = t.against, other = `${aName(a?.c)} block`.replace('  ', ' ');
    const how = !a ? '' : a.how === 'ground' ? ' on the ground' : a.how === 'on' ? ` on top of ${other}` : ` against ${other}`;
    if (!t.near) return `out of reach: a click walks you closer to put ${block}${how}${cell}`;
    return `click to put ${block}${how}${cell}`;
  }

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
    // what you reached for from too far: the walk over, how it went
    if (reaching && reaching.act) {
      const g = player.goal;
      if (reaching.walking) {
        if (g && Math.hypot(goalEnd(g).x - reaching.end.x, goalEnd(g).z - reaching.end.z) > 0.3) reaching = null;   // walked off elsewhere
        else if (!g) { reaching.walking = false; reaching.end = { x: player.pos.x, z: player.pos.z }; }
      } else if (Math.hypot(player.pos.x - reaching.end.x, player.pos.z - reaching.end.z) > 1.2) reaching = null;
    } else if (reaching && Math.hypot(player.pos.x - reaching.end.x, player.pos.z - reaching.end.z) > 1.2) reaching = null;
    // where a click would act, ten times a second (you move, and blocks come
    // and go, while the pointer stays put), and whenever the pointer moves
    if (!presence.connected) { ghost.visible = false; hovered = ''; }
    else if (performance.now() - aimed > 100) aim();
    paintLine();
  }
  // Where a click would act: under the pointer once it has moved since the
  // last click, else what you reached for. The faint block (or the outline)
  // goes there, and the line says it.
  function aim() {
    aimed = performance.now();
    const t = pointer && pointerFresh ? targetAt(pointer.x, pointer.y) : null;
    hovered = describe(t);
    // a logo block under the pointer: whose it is
    if (card) {
      if (isLogo(t?.under)) card.show(slugOf(t.under), pointer.x, pointer.y, { atShop: t.thing.kind === 'shop' && t.thing.at.shop === slugOf(t.under) });
      else card.hideSoon();
    }
    const r = reaching?.act && !reaching.walking ? judge() : null;
    // the faint block (or outline) under the pointer, where a click there
    // would act; else on what you walked to
    showAim(t && t.near && (t.act === 'put' || t.free) ? t : r);
    paintLine();
  }

  // A tap (no pointer to hover with): on a logo block, its card for a while.
  function peek(cx, cy) {
    if (!card || !presence.connected) return;
    const t = targetAt(cx, cy);
    if (isLogo(t?.under)) card.show(slugOf(t.under), cx, cy, { atShop: t.thing.kind === 'shop', ms: 8000 });
  }

  return {
    update, click, forget, hover, leave, targetAt, peek,
    // the shop whose card is showing, or null (for checks)
    get card() { return card?.slug ?? null; },
    get reach() { return reach; },
    get line() { return line.hidden ? '' : text.textContent; },
    // what a click from too far is walking you to, or did (for checks)
    get reaching() { return reaching && { ...reaching }; },
    get aiming() { return ghost.visible ? { x: ghost.position.x, y: ghost.position.y, z: ghost.position.z } : null; },
  };
}
