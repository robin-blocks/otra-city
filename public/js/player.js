// Third-person controller (WASD or an analog stick) with raycast collision
// against the loaded shop geometry itself — no separate collider data. The
// shop is axis-aligned, so per-axis movement + ray clamping gives natural
// wall sliding. A roundabout island is round, so a walk is bent round it
// instead (steerRound).
//
// The camera is two things that must not be confused: the RIG the visitor
// orbits and zooms (OrbitControls owns it, and `update` hands it over each
// frame), and the position the camera is actually rendered from once the
// world has had its say (`updateCamera`, which the page calls AFTER
// controls.update). Keeping them apart is what stops a doorway from
// rewriting the distance the visitor chose. See the block above the occlusion
// probe for why.
import * as THREE from 'three';
import { planGrid, blockTriangle, findWay } from './clearpath.mjs';

const UP = new THREE.Vector3(0, 1, 0);
const DOWN = new THREE.Vector3(0, -1, 0);
// how high a body steps up onto a shared-lot block: one block, 0.5 m, with a
// little over for a top that sits a hair high
const BLOCK_STEP = 0.55;
const KEYS = new Set([
  'KeyW', 'KeyA', 'KeyS', 'KeyD',
  'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight',
  'ShiftLeft', 'ShiftRight',
]);

export const CAM = {
  probe: 0.26,      // half-width of the occlusion probe: the camera is a box,
                    // not a line — half an avatar, the same scale as the body
                    // that would otherwise be inside the wall
  pad: 0.3,         // stand-off from whatever the probe hit
  hold: 0.5,        // seconds a pull-in survives after the view looks clear
  tighten: 20,      // how fast the camera closes on a goal inside the stand-off
  release: 5,       // and eases back out
  out: 2.0,         // metres a second: the cap on coming back out
  // First person is the bottom of the zoom range rather than a mode with
  // controls of its own: the rig keeps orbiting, and at or below fpEnter the
  // camera is simply drawn from the visitor's eyes instead of from the rig.
  //
  // Going IN is a distance: minZoom is controls.minDistance, the rig's floor
  // and also the floor a wall may push the camera to, and fpEnter sits
  // comfortably above it so the mode arrives however coarse the visitor's
  // wheel is — sitting the trigger exactly ON the floor made entry a question
  // of which way a float rounded.
  //
  // Coming OUT is a DIRECTION, not a distance, and the difference is the whole
  // bug. A threshold a little above the floor sounds equivalent: it is not.
  // A trackpad moves the distance a fraction of a percent per event, so
  // leaving took up to 28 of them (measured: 1 on a mouse notch, 3 on a firm
  // swipe, 28 on a gentle one) — and what it handed back was a camera 0.74 m
  // behind the visitor's eyes, which is the inside of their own head and reads
  // as nothing having happened. So ANY growth in the rig since the last frame
  // is the visitor asking to come out, whatever their device sends, and they
  // land at fpBack: far enough to see themselves, near enough that it reads as
  // a step backwards rather than a jump.
  minZoom: 0.7,
  fpEnter: 0.72,
  fpBack: 2.2,
  eye: 0.06,        // first-person eye above the follow target (the visor)
  // In first person the orbit angle IS the pitch, and it runs the other way —
  // a rig above the head looks DOWN. The third-person limits keep the rig out
  // of the pavement. At eye level you can look almost straight up or down.
  fpPolar: [0.05, Math.PI - 0.05],
  // While the body walks by itself (a click on the ground, "Walk there" on the
  // map) the camera eases round to look along the way, at this rate per
  // second: about 90% of a turn in a second. Walk test 2 saw only ~8 m of
  // pavement ahead because the camera kept facing the shopfronts
  // (docs/agent-presence/design.md, Robin 2026-12-16). Keys and the stick
  // steer relative to the camera, so they never turn it.
  look: 2.4,
  faceFor: 2,       // seconds an arrival may spend turning to face a building
};

// Metres out from a roundabout island's kerb at which a walk starts to bend
// round it (PlayerController.steerRound). Inside the carriageway ring, and
// short of the line a routed walk takes round it, (island + outer) / 2.
const ISLAND_STEER = 1.2;

// How near the point a stuck Walk there leg was heading for must be for the
// walk to plan its way round (PlayerController.wayRound): from the back wall
// of a shop to the middle of the road in front of it is about 18 m.
const ROUND_MAX = 40;
const ROUND_TRIES = 6;   // ways round one walk may plan before it is blocked

// Shut the planning grid's cells round everything solid at body height: the
// colliders' own triangles, so a door recess or a gap between two posts is
// as open as it really is (js/clearpath.mjs). A door is left open: it slides
// back as somebody comes (js/doors.js).
const _box = new THREE.Box3();
const _m = new THREE.Matrix4();
const _mi = new THREE.Matrix4();
const _ta = new THREE.Vector3();
const _tb = new THREE.Vector3();
const _tc = new THREE.Vector3();
function shutMesh(g, geo, m, lo, hi, r) {
  if (!geo.boundingBox) geo.computeBoundingBox();
  _box.copy(geo.boundingBox).applyMatrix4(m);
  if (_box.max.y < lo || _box.min.y > hi) return;
  if (_box.max.x < g.minX - r || _box.min.x > g.maxX + r || _box.max.z < g.minZ - r || _box.min.z > g.maxZ + r) return;
  const pos = geo.attributes.position;
  const idx = geo.index;
  const n = idx ? idx.count : pos.count;
  for (let t = 0; t + 2 < n; t += 3) {
    _ta.fromBufferAttribute(pos, idx ? idx.getX(t) : t).applyMatrix4(m);
    _tb.fromBufferAttribute(pos, idx ? idx.getX(t + 1) : t + 1).applyMatrix4(m);
    _tc.fromBufferAttribute(pos, idx ? idx.getX(t + 2) : t + 2).applyMatrix4(m);
    if (Math.max(_ta.y, _tb.y, _tc.y) < lo || Math.min(_ta.y, _tb.y, _tc.y) > hi) continue;
    blockTriangle(g, _ta.x, _ta.z, _tb.x, _tb.z, _tc.x, _tc.z, r);
  }
}
// `feet`: a shared-lot block whose top is within a step of the feet is
// ground to walk onto, not a wall to plan round (Building by hand)
function shutCells(g, objects, lo, hi, r, feet = -Infinity) {
  for (const o of objects) {
    if (!o.geometry?.attributes?.position || o.userData.door) continue;
    if (o.isInstancedMesh) {
      const step = o.userData.step;
      for (let k = 0; k < o.count; k++) {
        o.getMatrixAt(k, _mi);
        if (step && _mi.elements[13] + step / 2 - feet <= BLOCK_STEP) continue;
        shutMesh(g, o.geometry, _m.multiplyMatrices(o.matrixWorld, _mi), lo, hi, r);
      }
    } else {
      shutMesh(g, o.geometry, o.matrixWorld, lo, hi, r);
    }
  }
}

// Is this key going into a text box (the say box, js/talk.js)? Then it is
// not the body's.
export const typing = (e) => !!e.target?.closest?.('input, textarea, select, [contenteditable=""], [contenteditable="true"]');

export class PlayerController {
  constructor(avatar, camera, controls) {
    this.avatar = avatar;
    this.camera = camera;
    this.controls = controls;
    this.pos = avatar.group.position; // feet
    this.vel = new THREE.Vector3();
    this.yaw = Math.PI; // face -z (toward the shop) at spawn
    this.keys = new Set();
    this.stick = new THREE.Vector2(); // analog input: x right, y forward, unit disc
    this.colliders = [];   // the world: ground, street, plots
    this.extra = [];       // added and removed at runtime (venues)
    this.all = [];
    // Other people's bodies (js/presence.js): solid to walking and to a walk's
    // plan, but not to the camera (a passer-by behind you does not shove the
    // shot onto your back) nor underfoot. An array the presence keeps in place.
    this.people = [];
    this.enabled = false;
    this.ray = new THREE.Raycaster();
    this.radius = 0.28;
    this.rayHeights = [0.35, 0.95, 1.45]; // shins, hips, head — catches plinth/planks/bolt
    this.walked = 0;       // metres walked since the page loaded
    this.walkSpeed = 3.2;
    this.runSpeed = 5.6;
    // Click (or tap) to walk: a spot on the ground the body walks to by
    // itself, round whatever is in the way (clearWay), until it is there or
    // something stops it.
    // Keys and the stick always win. `reach` is how far away a spot may be:
    // far enough for a shopfront or two, near enough that crossing the city
    // is still a walk you choose step by step (docs/agent-presence/design.md).
    this.goal = null;          // { x, z, run, best, stall, look, path, i, face, aim, near } while walking
    this.lastWalk = null;      // 'arrived' | 'blocked' | 'cancelled' | 'too far'
    this.reach = 20;
    this.look = null;          // { az, k }: a look turn asked for this frame, applied to the rig
    this.followPos = new THREE.Vector3();
    // The camera, as three separate facts:
    //   camDir   which way the rig points, unit, target -> camera
    //   camWant  how far back the VISITOR asked to be. Only the orbit
    //            controls ever change it; no wall may.
    //   camDist  how far back the camera actually is, after the world
    this.camDir = new THREE.Vector3(0, 0, 1);
    this.camWant = 4.6;
    this.camDist = 4.6;
    this.camHold = 0;          // seconds left on the current pull-in
    this.camClear = Infinity;  // the closest thing the probe has seen lately
    this.camRigLast = 4.6;     // the rig distance as of the last frame's end
    this.camWrote = new THREE.Vector3(NaN, NaN, NaN);  // where we last put it
    this.camDrawn = false;     // the camera sits where the world let it, not on the rig
    this.firstPerson = false;
    this.orbitPolar = null;    // the third-person polar limits, while in first
    // scratch, so the per-frame camera work allocates nothing. 0..3 belong to
    // probeCamera; 4 is everyone else's, so no caller has to know.
    this._v = [0, 1, 2, 3, 4].map(() => new THREE.Vector3());
    // How far a visitor may wander: null for anywhere (the city's own page:
    // solid things stop you, and nothing else does), a { x, z } box, or an
    // (x, z) => boolean. The city used to pass its walkable fence here, and
    // the ground past the fence looked exactly like the ground inside it, so
    // a visitor walking across open ground met a wall they could not see
    // (Robin, Polydance OTRA-1, 2026-12-19: "I don't like invisible walls").
    this.bounds = null;

    // OrbitControls runs its own update() from inside its pointer, wheel and
    // touch handlers, between our frames. Between frames the camera is where
    // the WORLD let it be drawn (camDist), not on the rig (camWant), so an
    // update run there rebuilt the orbit at the wall's distance, readRig took
    // that as the visitor's own choice, and the camera stayed jammed against
    // their back after they had turned away and walked off: one drag past a
    // shopfront and a 10 m rig became 1.9 m for good, or, under 0.72 m, first
    // person. The walk test of 2026-12-15 hit it six times. So an update the
    // controls run between frames is run on the rig, and the camera is drawn
    // back afterwards.
    const orbit = controls.update.bind(controls);
    controls.update = (...args) => (this.camDrawn && this.camera.position.equals(this.camWrote)
      ? this.orbitRig(orbit, args)
      : orbit(...args));

    // A drag during a walk is the visitor taking the camera back: it stops
    // turning to look along the way until the next walk. A press that does not
    // travel is a click, and the click starts a new walk that looks again.
    // (Not OrbitControls' 'start' event: that fires for the wheel too, and a
    // zoom is not a choice of where to look.)
    const el = controls.domElement;
    let press = null;
    el.addEventListener('pointerdown', (e) => { press = { id: e.pointerId, x: e.clientX, y: e.clientY }; });
    el.addEventListener('pointermove', (e) => {
      if (press && e.pointerId === press.id && this.goal
        && Math.hypot(e.clientX - press.x, e.clientY - press.y) > 8) this.goal.look = false;
    });
    const release = () => { press = null; };
    el.addEventListener('pointerup', release);
    el.addEventListener('pointercancel', release);

    addEventListener('keydown', (e) => {
      if (typing(e)) return;   // a letter for the say box, not a step
      if (KEYS.has(e.code)) {
        this.keys.add(e.code);
        e.preventDefault();
      }
    });
    addEventListener('keyup', (e) => this.keys.delete(e.code));
    addEventListener('blur', () => this.keys.clear());
  }

  // Walk to a spot on the ground. Refused (false) beyond `reach`, measured
  // flat, so a spot up a stand counts by how far away it is, not how high.
  // A refused spot still ends the walk in hand: you pointed somewhere new.
  // `face`, a yaw, turns the body (and the camera) that way on arrival: a
  // walk to a mark (js/marks.js) ends turned to the person or the door.
  // `steady` turns the camera to that heading from the start and holds it,
  // instead of looking along the way: a walk within reach of a block
  // (js/hands.js) keeps the picture it was clicked in.
  walkTo(x, z, { run = false, face = null, steady = false } = {}) {
    const d = Math.hypot(x - this.pos.x, z - this.pos.z);
    if (!Number.isFinite(d) || d > this.reach) {
      this.goal = null;
      this.lastWalk = 'too far';
      return false;
    }
    this.setWay(x, z, run, false, face, steady && face != null);
    this.lastWalk = null;
    return true;
  }

  // The way to (x, z) round whatever is solid at body height, as points to
  // walk through, the last one the spot (stepped clear of a wall if it was
  // against one); a single point when the straight line is clear. Null when
  // there is no way to be found nearby: then the walk goes straight, and
  // stops where it is stopped, as it always did.
  clearWay(x, z) {
    if (!this.enabled) return null;
    const g = planGrid(this.pos.x, this.pos.z, x, z);
    const hs = this.rayHeights;
    const lo = this.pos.y + hs[0] - 0.02, hi = this.pos.y + hs[hs.length - 1] + 0.02;
    // the body's half-width, and half a cell's diagonal, so a way through
    // open cells keeps the whole body clear
    shutCells(g, this.all, lo, hi, this.radius + g.cell * Math.SQRT1_2, this.pos.y);
    shutCells(g, this.people, lo, hi, this.radius + g.cell * Math.SQRT1_2);
    return findWay(g, this.pos.x, this.pos.z, x, z, { free: (px, pz) => this.inBounds(px, pz) });
  }

  // A click walk's goal: the way round, or the straight line if none was
  // found. It looks toward the spot pointed at, not each corner of the way,
  // so a step round a post doesn't swing the view about.
  setWay(x, z, run, replanned = false, face = null, steady = false) {
    const way = this.clearWay(x, z) || [{ x, z }];
    const first = way[0];
    // a new click looks again; a second look for a way keeps a drag's say,
    // and the way it was to end up facing
    const look = replanned && this.goal ? this.goal.look : true;
    if (replanned && this.goal) ({ face, steady } = this.goal);
    this.goal = {
      x: first.x, z: first.z, run, stall: 0, look, i: 0, face, steady, turned: 0,
      best: Math.hypot(first.x - this.pos.x, first.z - this.pos.z),
      path: way.length > 1 ? way : null, aim: way[way.length - 1], near: 0.35, replanned,
    };
  }

  // Walk a way through several points, the last one the destination: the
  // body's half of "Walk there" on the map (the page finds the way along the
  // roads, js/route.mjs). No reach: the way is walked, every metre of it,
  // and it ends like any walk, arrived, blocked or taken over. `face` is the
  // yaw to turn to on arrival, the building the walk was to.
  walkPath(points, { run = false, face = null } = {}) {
    const pts = (points || []).filter((q) => Number.isFinite(q?.x) && Number.isFinite(q?.z));
    if (!pts.length) { this.goal = null; this.lastWalk = 'too far'; return false; }
    const d = Math.hypot(pts[0].x - this.pos.x, pts[0].z - this.pos.z);
    this.goal = { x: pts[0].x, z: pts[0].z, run, best: d, stall: 0, look: true, path: pts, i: 0, face, turned: 0 };
    this.lastWalk = null;
    return true;
  }

  // A leg of a walk along a way (walkPath) that has stopped getting closer:
  // plan round whatever stopped it to the point the leg was heading for, as
  // a click walk does, and walk that in the leg's place. The road legs of
  // "Walk there" are clear by construction; the leg from where you stand onto
  // the nearest road is a straight line, and since a visitor can stand
  // anywhere (Polydance OTRA-1, 2026-12-19) it can start out in the dark
  // behind a row of shops and run into the back of one. Again only from
  // somewhere new: the plan's body is round and the walking one has square
  // shoulders, so a way through the 2 m between two shops can catch a corner
  // and need a second look from there; a walk stuck where it last looked is
  // blocked. Returns whether it found a way.
  wayRound(g) {
    if (!g.path || (g.rounds ?? 0) >= ROUND_TRIES) return false;
    if (g.roundAt && Math.hypot(this.pos.x - g.roundAt.x, this.pos.z - g.roundAt.z) < 1) return false;
    if (Math.hypot(g.x - this.pos.x, g.z - this.pos.z) > ROUND_MAX) return false;
    const way = this.clearWay(g.x, g.z);
    const end = way?.[way.length - 1];
    if (!way || way.length < 2 || Math.hypot(end.x - g.x, end.z - g.z) > 0.01) return false;
    // the corners of the way round are walked as a click walk's are, close:
    // cutting one by the 0.8 m a road's points allow puts the body back on
    // the corner of the shop it was going round
    const round = way.slice(0, -1).map((q) => ({ x: q.x, z: q.z, near: 0.35 }));
    g.path = [...g.path.slice(0, g.i), ...round, ...g.path.slice(g.i)];
    g.rounds = (g.rounds ?? 0) + 1;
    g.roundAt = { x: this.pos.x, z: this.pos.z };
    g.x = g.path[g.i].x; g.z = g.path[g.i].z;
    g.best = Math.hypot(g.x - this.pos.x, g.z - this.pos.z);
    g.stall = 0;
    return true;
  }

  stopWalk(why = 'cancelled') {
    if (!this.goal) return;
    this.goal = null;
    this.lastWalk = why;
  }

  // How far the rig's heading is from `az`, the short way, in radians.
  // Headings are the rig's direction, target -> camera: the camera BEHIND
  // someone facing `az - PI`.
  lookLeft(az) {
    const cur = Math.atan2(this.camDir.x, this.camDir.z);
    return Math.atan2(Math.sin(az - cur), Math.cos(az - cur));
  }

  // Ask the camera to come round, this frame, towards heading `az`. Applied
  // in update() once the rig has been read back, so a drag between frames is
  // in it first. Returns how far it still has to go before this frame's share.
  lookTurn(az, dt) {
    this.look = { az, k: 1 - Math.exp(-CAM.look * dt) };
    return this.lookLeft(az);
  }

  // This frame's share of the look turn, keeping the rig's height: the
  // visitor's own pitch and zoom are theirs.
  turnRig({ az, k }) {
    const a = Math.atan2(this.camDir.x, this.camDir.z) + this.lookLeft(az) * k;
    const y = this.camDir.y;
    const h = Math.sqrt(Math.max(0, 1 - y * y));
    this.camDir.set(Math.sin(a) * h, y, Math.cos(a) * h);
  }

  // Touch joystick feed. Push to the rim to run; below the dead zone it's idle.
  setStick(x, y) {
    this.stick.set(x, y);
    if (this.stick.length() < 0.12) this.stick.set(0, 0);
    else if (this.stick.length() > 1) this.stick.normalize();
  }

  setColliders(list) {
    this.colliders = list;
    this.all = [...this.colliders, ...this.extra];
    // Block edits refresh the colliders for everyone. Only initial loading
    // should set the camera target and infer a zoom distance from it.
    if (this.enabled) return;
    this.enabled = true;
    this.followPos.set(this.pos.x, this.pos.y + 1.15, this.pos.z);
    this.controls.target.copy(this.followPos);
    this.aimCamera();
  }

  // Relative mouse motion turns the view in place. Read any wheel input
  // first, and update the ray immediately for clicks between drawn frames.
  mouseLook(dx, dy) {
    if (this.goal) this.goal.look = false;
    this.readRig();
    const sensitivity = 0.0025;
    const yaw = Math.atan2(this.camDir.x, this.camDir.z) - dx * sensitivity;
    const polar = THREE.MathUtils.clamp(Math.acos(this.camDir.y) - dy * sensitivity, ...CAM.fpPolar);
    this.camDir.setFromSphericalCoords(1, polar, yaw);
    this.eyeRig();
    this.camera.updateMatrixWorld();
  }

  // First person, as an orbit rig: the camera sits at the visitor's eyes and
  // the ORBIT TARGET moves camWant metres in front of them.
  //
  // The obvious arrangement — camera on the target, look along -camDir — is
  // the one that does not work. OrbitControls runs its own update() from
  // inside its wheel and pointer handlers, between our frames, and it rebuilds
  // its angles from whatever `camera.position - target` happens to be; a
  // camera sitting ON its target is a zero-length offset, so every scroll and
  // every drag arrived with the look angle already collapsed onto a limit and
  // the zoom clamped back up off the floor. With the target ahead the offset
  // is honest — radius camWant, direction camDir — and because the pair is
  // rebuilt from camDir every frame, orbiting it turns the visitor in place.
  eyeRig() {
    // Keep the eyes over the feet even while sprinting or stepping up.
    this.followPos.copy(this.pos).addScaledVector(UP, 1.15);
    this.camera.position.copy(this.followPos).addScaledVector(UP, CAM.eye);
    this.controls.target.copy(this.camera.position).addScaledVector(this.camDir, -this.camWant);
    this.camera.lookAt(this.controls.target);
  }

  // Read the rig back off the camera: which way it points and how far back the
  // visitor has it. OrbitControls calls its own update() from inside its
  // pointer and wheel handlers, so between our frames the camera moves — and
  // that movement is the visitor's input, not something to overwrite.
  readRig() {
    const eye = this._v[4].subVectors(this.camera.position, this.controls.target);
    const d = eye.length();
    if (d <= 1e-4) return;
    this.camDir.copy(eye).divideScalar(d);
    this.camWant = d;
  }

  // One of OrbitControls' own between-frame updates, run on the rig: the
  // camera goes back out to camWant, the drag or scroll is applied there, the
  // result is read as the rig, and the camera is drawn back on the new line at
  // no more than the distance the world allowed. The next frame's probe
  // decides where it really goes, and turning away from the wall lets it ease
  // back out to the distance the visitor chose.
  orbitRig(orbit, args) {
    const t = this.controls.target;
    this.camera.position.copy(t).addScaledVector(this.camDir, this.camWant);
    const changed = orbit(...args);
    this.readRig();
    this.camera.position.copy(t).addScaledVector(this.camDir, Math.min(this.camDist, this.camWant));
    this.camWrote.copy(this.camera.position);
    return changed;
  }

  // Take the camera's current position as the rig, and forget everything the
  // last one had learned about walls. The page calls this after placing a shot
  // by hand — a spawn, a permalink establishing shot, a teleport in the client
  // check — because otherwise the next frame would put the camera back where
  // the old rig said, at the distance the old room allowed.
  aimCamera() {
    this.readRig();
    this.camDist = this.camWant;
    this.camClear = Infinity;
    this.camHold = 0;
    // a hand-placed shot is the rig, not a scroll: it must not read as the
    // visitor asking to leave first person, and it decides the mode itself
    this.camRigLast = this.camWant;
    this.setFirstPerson(this.camWant <= CAM.fpEnter);
  }

  // Keep the orbit direction as the look direction at minimum zoom.
  setFirstPerson(on) {
    if (on === this.firstPerson) return;
    this.firstPerson = on;
    if (this.avatar.setFirstPerson) this.avatar.setFirstPerson(on);
    const c = this.controls;
    c.domElement?.classList.toggle('first-person', on);
    if (on) {
      this.orbitPolar = [c.minPolarAngle, c.maxPolarAngle];
      [c.minPolarAngle, c.maxPolarAngle] = CAM.fpPolar;
    } else if (this.orbitPolar) {
      [c.minPolarAngle, c.maxPolarAngle] = this.orbitPolar;
      this.orbitPolar = null;
    }
  }

  addColliders(list) {
    this.extra.push(...list);
    this.all = [...this.colliders, ...this.extra];
  }

  removeColliders(list) {
    const drop = new Set(list);
    this.extra = this.extra.filter((c) => !drop.has(c));
    this.all = [...this.colliders, ...this.extra];
  }

  setBounds(bounds) {
    this.bounds = bounds;
  }

  // Round things in the road ([{ x, z, r }], the roundabout islands) that a
  // walk flows round rather than stops at. See steerRound.
  setIslands(list) {
    this.islands = list || [];
  }

  // Bend a walk round an island instead of into it. Movement is clamped per
  // axis, which slides you along a wall but not round a circle: walking a
  // road's centre line into an island has nothing on either axis to slide
  // along, so you stopped dead against the kerb and stayed there (Robin,
  // 2026-12-16). So inside ISLAND_STEER of the kerb, the heading turns
  // toward the kerb's tangent — more the closer you are and the more
  // head-on — and at the kerb nothing inward is left. It goes round the side
  // you were already heading for; dead centre it goes left, the way the
  // island's chevrons point. Speed is kept. Returns whether it steered.
  // For the keys, the stick and a walk going straight: a click walk plans
  // its own way round what is in the way (clearWay), and update() leaves a
  // planned way alone.
  steerRound(v) {
    const speed = Math.hypot(v.x, v.z);
    if (!this.islands?.length || speed < 1e-3) return false;
    let steered = false;
    for (const o of this.islands) {
      const ox = this.pos.x - o.x;
      const oz = this.pos.z - o.z;
      const d = Math.hypot(ox, oz);
      const kerb = o.r + this.radius + 0.05;
      if (d > kerb + ISLAND_STEER || d < 1e-3) continue;
      const nx = ox / d, nz = oz / d;                   // outward
      let hx = v.x / speed, hz = v.z / speed;           // heading
      const inward = -(hx * nx + hz * nz);
      if (inward <= 0) continue;
      const tx = -nz, tz = nx;                          // one way round
      const along = hx * tx + hz * tz;
      // the side already being walked toward; dead centre, the walker's left
      const s = Math.abs(along) > 0.05 ? Math.sign(along) : Math.sign(hz * tx - hx * tz) || 1;
      const k = (1 - THREE.MathUtils.smoothstep(d, kerb, kerb + ISLAND_STEER)) * inward;
      hx += (s * tx - hx) * k;
      hz += (s * tz - hz) * k;
      if (d <= kerb) {
        const hn = hx * nx + hz * nz;
        if (hn < 0) { hx -= hn * nx; hz -= hn * nz; }
      }
      const h = Math.hypot(hx, hz) || 1;
      v.x = (hx / h) * speed;
      v.z = (hz / h) * speed;
      steered = true;
    }
    return steered;
  }

  inBounds(x, z) {
    const b = this.bounds;
    if (!b) return true;
    return typeof b === 'function' ? b(x, z) : Math.abs(x) <= b.x && Math.abs(z) <= b.z;
  }

  // How far the body may move along an axis. Down the middle at shins, hips
  // and head; and at the shins down both sides too, because a post or a pole
  // thinner than the body was missed by the middle rays, and a body could
  // walk half into one and wedge itself between a post and a shopfront (walk
  // test 3, docs/agent-presence/walk-test-3.md). A side ray stops the body as
  // far back as a middle one does: square shoulders, a little more careful
  // than the round body the grid in clearWay plans round.
  // Shared-lot blocks are climbable (docs/agent-presence/design.md, Building
  // by hand): a body steps up one block, 0.5 m, where elsewhere it steps up
  // less than 0.45. True for a hit on a block whose top is within that step
  // of the feet.
  stepsOnto(hit) {
    const step = hit.object.userData?.step;
    if (!step || hit.instanceId == null) return false;
    hit.object.getMatrixAt(hit.instanceId, this._stepM || (this._stepM = new THREE.Matrix4()));
    const top = this._stepM.elements[13] + step / 2;
    return top - this.pos.y <= BLOCK_STEP;
  }

  castAxis(dir, dist) {
    let allowed = dist;
    if (!this.castRays) {
      const side = this.radius * 0.9;
      this.castRays = [...this.rayHeights.map((h) => [0, h]), [side, this.rayHeights[0]], [-side, this.rayHeights[0]]];
    }
    for (const [s, h] of this.castRays) {
      this.ray.set(new THREE.Vector3(this.pos.x + dir.z * s, this.pos.y + h, this.pos.z - dir.x * s), dir);
      this.ray.far = dist + this.radius;
      // a block whose top is within a step is walked onto, not into: the
      // ground snap below lifts the body onto it (only blocks: an island's
      // kerb is kept taller than a step on purpose, js/roads.js)
      let hit = this.ray.intersectObjects(this.all, false).find((x) => !this.stepsOnto(x));
      if (this.people.length) {
        const someone = this.ray.intersectObjects(this.people, false)[0];
        if (someone && (!hit || someone.distance < hit.distance)) hit = someone;
      }
      if (hit) allowed = Math.min(allowed, Math.max(0, hit.distance - this.radius));
    }
    return allowed;
  }

  // The closest the camera may sit along `camDir` without the world getting
  // into the lens, or Infinity if the view is clear all the way back to where
  // the visitor asked to be.
  //
  // Two things here are the difference between a camera that works indoors
  // and the one that used to strobe:
  //
  //   * The probe reaches to the distance the visitor WANTS, never to where
  //     the camera currently is. A ray that stops at a camera already pulled
  //     in to a metre cannot see the wall two metres out that pulled it in;
  //     it reports a clear view, the camera eases back, hits the wall again,
  //     and the shot oscillates for as long as you stand in the room.
  //   * It is a bundle, not a line. A doorway edge, the gap between two
  //     treads, a rail with air under it — a single ray threads all of them
  //     and reports open sky from inside a wall for the odd frame. The
  //     offsets are half an avatar apart at the camera end and converge on
  //     the visitor, so the probe is the cone an avatar-sized camera sweeps.
  probeCamera(want) {
    const [dir, right, up, tmp] = this._v;
    right.crossVectors(this.camDir, UP);
    if (right.lengthSq() < 1e-8) right.set(1, 0, 0);   // looking straight down
    right.normalize();
    up.crossVectors(right, this.camDir).normalize();
    const t = this.controls.target;
    let clear = Infinity;
    for (const [ox, oy] of [[0, 0], [1, 0], [-1, 0], [0, 1], [0, -1]]) {
      dir.copy(this.camDir).multiplyScalar(want)
        .addScaledVector(right, ox * CAM.probe)
        .addScaledVector(up, oy * CAM.probe);
      const reach = dir.length();
      dir.divideScalar(reach);
      this.ray.set(tmp.copy(t), dir);
      this.ray.far = reach;
      const hit = this.ray.intersectObjects(this.all, false)[0];
      // along the rig, not along this ray: an off-axis ray runs further for
      // the same stand-off, and using its raw distance would let the camera
      // creep into the surface the outer rays found
      if (hit) clear = Math.min(clear, hit.distance * dir.dot(this.camDir) - CAM.pad);
    }
    return clear;
  }

  // Resolve the camera against the world. The page calls this AFTER
  // controls.update(), so what it reads is the visitor's own orbit and zoom
  // with nothing of last frame's wall in it, and what it writes is the last
  // word before the frame is drawn.
  updateCamera(dt) {
    const target = this.controls.target;
    const eye = this._v[4].subVectors(this.camera.position, target);
    const d = eye.length();
    if (d > 1e-4) {
      this.camDir.copy(eye).divideScalar(d);
      this.camWant = d;
    }
    if (this.firstPerson) {
      if (this.camWant > this.camRigLast + 1e-4) {   // scrolled OUT, any amount
        this.setFirstPerson(false);
        this.camWant = CAM.fpBack;
      }
    } else if (this.camWant <= CAM.fpEnter) {
      this.setFirstPerson(true);
    }
    if (this.firstPerson) {
      this.camDist = 0;
      this.eyeRig();
    } else {
      this.controls.target.copy(this.followPos);   // no-op except on the way out
      const want = Math.max(CAM.minZoom, this.camWant);
      const clear = this.enabled ? this.probeCamera(want) : Infinity;
      const allowed = Math.max(CAM.minZoom, Math.min(want, clear));
      // A pull-in is held for a moment after the probe next says "clear": a
      // door leaf sweeping past, a peer crossing behind you or a tread the
      // bundle only half catches would otherwise let the camera start back
      // out and be slapped in again, which is the jerk itself.
      if (allowed <= this.camClear) {
        this.camClear = allowed;
        this.camHold = CAM.hold;
      } else if ((this.camHold -= dt) <= 0) {
        this.camClear = allowed;
      }
      // Coming out is capped at a WALKING PACE. It used to be a plain
      // proportional ease, which means the further out the camera wants to
      // be the faster it goes — so walking along a colonnade, where a column
      // crosses the lens about twice a second, the camera slammed in 3.3 m,
      // glided back out 1.2 m and was slammed in again, over and over. That
      // sawtooth is what a visitor calls shudder. A cap plus a longer hold
      // turns the same geometry into a breath of about 20 cm.
      //
      // Going in stays immediate when a wall arrives all at once, because a
      // frame of wall interior is worse than any jump. Only that: the probe
      // keeps CAM.pad of stand-off from whatever it hit, so a goal inside
      // that margin is still short of the surface and can be eased to.
      const goal = this.camClear;
      if (goal < this.camDist) {
        this.camDist = goal < this.camDist - CAM.pad
          ? goal
          : THREE.MathUtils.lerp(this.camDist, goal, 1 - Math.exp(-CAM.tighten * dt));
      } else {
        const eased = THREE.MathUtils.lerp(this.camDist, goal, 1 - Math.exp(-CAM.release * dt));
        this.camDist = Math.min(eased, this.camDist + CAM.out * dt);
      }
      this.camera.position.copy(target).addScaledVector(this.camDir, this.camDist);
    }
    this.camRigLast = this.camWant;
    this.camWrote.copy(this.camera.position);
    // in first person the camera IS the rig; behind the visitor it is only
    // where the world let it be, until update() puts the rig back
    this.camDrawn = !this.firstPerson;
  }

  update(dt, time) {
    const k = (c) => this.keys.has(c);
    let iz = (k('KeyW') || k('ArrowUp') ? 1 : 0) - (k('KeyS') || k('ArrowDown') ? 1 : 0);
    let ix = (k('KeyD') || k('ArrowRight') ? 1 : 0) - (k('KeyA') || k('ArrowLeft') ? 1 : 0);
    let maxSpeed = k('ShiftLeft') || k('ShiftRight') ? this.runSpeed : this.walkSpeed;
    if (!iz && !ix && this.stick.lengthSq() > 0) {
      // keys win when both are present; the stick walks, and runs at the rim
      ix = this.stick.x;
      iz = this.stick.y;
      maxSpeed = THREE.MathUtils.lerp(this.walkSpeed, this.runSpeed,
        THREE.MathUtils.smoothstep(this.stick.length(), 0.7, 1));
    }

    const desired = new THREE.Vector3();
    if (this.enabled && (iz || ix)) {
      const fwd = this.camera.getWorldDirection(new THREE.Vector3());
      fwd.y = 0;
      fwd.normalize();
      const right = new THREE.Vector3().crossVectors(fwd, UP);
      desired.addScaledVector(fwd, iz).addScaledVector(right, ix).normalize();
      desired.multiplyScalar(maxSpeed);
      this.yaw = Math.atan2(desired.x, desired.z);
      this.stopWalk('cancelled');
    } else if (this.enabled && this.goal) {
      const g = this.goal;
      let dx = g.x - this.pos.x;
      let dz = g.z - this.pos.z;
      let dist = Math.hypot(dx, dz);
      // a point on the way, not the end of it: walked through, not stopped at
      const last = !g.path || g.i >= g.path.length - 1;
      if (!last && dist < (g.path[g.i].near ?? g.near ?? 0.8)) {
        g.i++;
        g.x = g.path[g.i].x; g.z = g.path[g.i].z;
        dx = g.x - this.pos.x; dz = g.z - this.pos.z;
        dist = Math.hypot(dx, dz);
        g.best = dist; g.stall = 0;
      }
      const end = !g.path || g.i >= g.path.length - 1;
      if (end && (dist < 0.3 || g.turned > 0)) {
        // There. A walk to a building turns to face it, as a visitor would,
        // and the camera comes round with it; then the walk is over and the
        // picture stays still (a picture stays true until the agent acts).
        if (g.face != null && g.turned < CAM.faceFor) {
          g.turned += dt;
          this.yaw = g.face;
          if (!g.look || Math.abs(this.lookTurn(g.face + Math.PI, dt)) < 0.02) this.stopWalk('arrived');
        } else {
          this.stopWalk('arrived');
        }
      } else {
        // ease in over the last metre or so, so the body stops ON the spot
        // instead of sailing past it
        const top = g.run ? this.runSpeed : this.walkSpeed;
        const speed = end ? Math.min(top, 0.6 + dist * 3) : top;
        desired.set(dx / dist, 0, dz / dist).multiplyScalar(speed);
        this.yaw = Math.atan2(dx, dz);
        // look along the way (a click walk: toward the spot pointed at); the
        // last half metre is too short a line to take a direction from. A
        // steady walk looks the way it will end up facing, all the way.
        const lx = g.aim ? g.aim.x - this.pos.x : dx, lz = g.aim ? g.aim.z - this.pos.z : dz;
        if (g.look && g.steady) this.lookTurn(g.face + Math.PI, dt);
        else if (g.look && Math.hypot(lx, lz) > 0.5) this.lookTurn(Math.atan2(-lx, -lz), dt);
        // Something in the way (a post, a planter, a person) shows up as a
        // walk that stops getting closer. Give up rather than push forever:
        // seeing that you stopped short is part of the walk.
        // A click walk looks for a way once more first: what stopped it may
        // have moved, or be something the plan could not see.
        // A walk along a way (Walk there) plans its way round to the point it
        // was heading for, unless it is stuck where it last did (wayRound).
        if (dist < g.best - 0.05) { g.best = dist; g.stall = 0; }
        else if ((g.stall += dt) > 0.8) {
          if (g.aim && !g.replanned) this.setWay(g.aim.x, g.aim.z, g.run, true);
          else if (g.aim || !this.wayRound(g)) this.stopWalk('blocked');
        }
      }
    }
    // round an island, not into it; the body faces the way it actually goes.
    // A walk on a planned way (clearWay, or Walk there's roads) goes round
    // already, and a nudge off its legs would only make it miss a point.
    if (!this.goal?.path && this.steerRound(desired)) this.yaw = Math.atan2(desired.x, desired.z);
    this.vel.lerp(desired, 1 - Math.exp(-12 * dt));
    if (this.vel.lengthSq() < 1e-4) this.vel.set(0, 0, 0);

    // per-axis move with ray clamping (axis-aligned world -> free wall sliding)
    const mx = this.vel.x * dt;
    const mz = this.vel.z * dt;
    const x0 = this.pos.x, z0 = this.pos.z;
    // an axis move that would leave the bounds (if the page set any) is
    // dropped, which slides you along their edge exactly like a wall
    if (mx) {
      const nx = this.pos.x + Math.sign(mx) * this.castAxis(new THREE.Vector3(Math.sign(mx), 0, 0), Math.abs(mx));
      if (this.inBounds(nx, this.pos.z)) this.pos.x = nx;
    }
    if (mz) {
      const nz = this.pos.z + Math.sign(mz) * this.castAxis(new THREE.Vector3(0, 0, Math.sign(mz)), Math.abs(mz));
      if (this.inBounds(this.pos.x, nz)) this.pos.z = nz;
    }
    // metres actually walked, never a teleport: the page folds its help
    // panel once the visitor has shown they know how to move
    this.walked += Math.hypot(this.pos.x - x0, this.pos.z - z0);

    // ground snap (handles the 0.25 m floor slab + runway lip as walkable steps)
    if (this.enabled) {
      this.ray.set(new THREE.Vector3(this.pos.x, this.pos.y + 1.6, this.pos.z), DOWN);
      this.ray.far = 4;
      const hit = this.ray.intersectObjects(this.all, false)[0];
      const gy = hit ? hit.point.y : 0;
      const step = hit?.object.userData?.step ? BLOCK_STEP : 0.45;
      // Plant feet immediately on a higher surface. The camera already
      // eases the change in height independently. Ease down off ledges.
      if (gy > this.pos.y && gy - this.pos.y < step) this.pos.y = gy;
      else if (gy < this.pos.y) this.pos.y += (gy - this.pos.y) * (1 - Math.exp(-25 * dt));
    }

    // face movement direction (shortest arc)
    const cur = this.avatar.group.rotation.y;
    let d = this.yaw - cur;
    d = Math.atan2(Math.sin(d), Math.cos(d));
    this.avatar.group.rotation.y = cur + d * (1 - Math.exp(-14 * dt));

    // Chase camera, first half: the target follows the visitor and the RIG is
    // handed to OrbitControls at the distance the visitor asked for — never at
    // the one a wall imposed last frame. The world gets its say in
    // updateCamera(), which the page calls after controls.update().
    //
    // Anything that moved the camera since we last wrote it — a spawn, a
    // teleport from the client check, a drag or scroll in first person — is
    // the rig now. (Behind the visitor a drag or scroll never gets here:
    // orbitRig has already taken it as the rig and written the camera.)
    if (!this.camera.position.equals(this.camWrote)) this.readRig();
    // the look turn asked for above, applied to the rig now that it has been
    // read back: the visitor's own drags are in it, and this goes on top
    if (this.look) { this.turnRig(this.look); this.look = null; }
    if (this.firstPerson) {
      this.eyeRig();
    } else {
      this.followPos.lerp(this._v[4].set(this.pos.x, this.pos.y + 1.15, this.pos.z), 1 - Math.exp(-10 * dt));
      this.controls.target.copy(this.followPos);
      this.camera.position.copy(this.controls.target).addScaledVector(this.camDir, this.camWant);
    }
    this.camDrawn = false;

    const speed = dt > 0 ? Math.hypot(this.pos.x - x0, this.pos.z - z0) / dt : 0;
    this.avatar.update(dt, speed, time);
    return speed;
  }
}
