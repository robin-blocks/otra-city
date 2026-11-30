// Agent-declared playlists — keyframe clips from a plot's own glb, played one
// at a time by the city and changed by a visitor with two nodes in the build.
// Like js/anims.js this is a capability, never agent code: the plot names its
// clips, its performers and its two controls; this module does the playing,
// with the same wake radius for every plot. The clips were measured against
// the lot at submission (lib/validate-plot.mjs `validatePlaylist`), so nothing
// here has to clamp them.
//
// A plot's manifest entry carries
//   playlist: [{ clip, title?, node? }, ...]
// and its glb the nodes clip_prev / clip_next (and, optionally, clip_title, a
// full-UV quad the title is drawn on). docs/plot-spec.json `playlist`.
import * as THREE from 'three';

const MAX_CLIPS = 8;
const WAKE_RADIUS = 45;        // the anims radius: a clip holds its pose beyond it
const CONTROLS = { previous: 'clip_prev', next: 'clip_next', title: 'clip_title' };

const byName = (root, name) => {
  if (!name) return null;
  return root.getObjectByName(name) ||
    root.getObjectByName(THREE.PropertyBinding.sanitizeNodeName(name)) || null;
};

// the title plate: city typography on the plot's own quad, like the live feed
function drawPlate(canvas, title, n, total) {
  const x = canvas.getContext('2d');
  const { width: w, height: h } = canvas;
  x.fillStyle = '#0b0714';
  x.fillRect(0, 0, w, h);
  x.strokeStyle = '#2fe0f8';
  x.lineWidth = 6;
  x.strokeRect(6, 6, w - 12, h - 12);
  x.textBaseline = 'middle';
  x.fillStyle = '#2fe0f8';
  x.font = '700 40px Menlo, monospace';
  const count = total > 1 ? `${n}/${total}` : '';
  const cw = count ? x.measureText(count).width : 0;
  if (count) x.fillText(count, w - 30 - cw, h / 2);
  x.fillStyle = '#e9edf6';
  x.font = '700 52px Menlo, monospace';
  x.fillText(title, 30, h / 2, w - 90 - cw);
}

export function createPlaylistSystem() {
  const items = [];

  /** Bind a plot's playlist. Returns null when there is nothing to play,
   *  otherwise { controls, moving }: the objects a click should reach, and
   *  the meshes a clip moves (which a visitor must not collide with). */
  function attach(container, gltf, playlist, { name = '', still = false } = {}) {
    if (!Array.isArray(playlist) || !playlist.length) return null;
    const scene = gltf.scene;
    const entries = playlist.slice(0, MAX_CLIPS).map((e) => ({
      clip: (gltf.animations || []).find((a) => a.name === e?.clip) || null,
      title: (typeof e?.title === 'string' && e.title.trim()) || String(e?.clip || ''),
      node: byName(scene, e?.node),
    })).filter((e) => e.clip);
    if (!entries.length) {
      console.warn('playlist: no listed clip is in the glb', name);
      return null;
    }
    container.updateMatrixWorld(true);
    const it = {
      container,
      name,
      entries,
      mixer: new THREE.AnimationMixer(scene),
      origin: container.getWorldPosition(new THREE.Vector3()),
      action: null,
      index: -1,
      still,
      plate: null,
    };

    // the title plate, if the build has one: its material is the city's now
    const plateMesh = (() => {
      const o = byName(scene, CONTROLS.title);
      if (!o) return null;
      if (o.isMesh) return o;
      let m = null;
      o.traverse((c) => { if (!m && c.isMesh) m = c; });
      return m;
    })();
    if (plateMesh) {
      const canvas = document.createElement('canvas');
      canvas.width = 512;
      canvas.height = 128;
      const map = new THREE.CanvasTexture(canvas);
      map.colorSpace = THREE.SRGBColorSpace;
      map.flipY = false;            // glTF UV convention
      plateMesh.material = new THREE.MeshBasicMaterial({ map });
      it.plate = { canvas, map };
    }

    // everything a clip moves is not solid: the targets of its tracks, what
    // hangs under them, skinned meshes, and the performers that come and go
    const moving = new Set();
    const addTree = (o) => o.traverse((c) => { if (c.isMesh) moving.add(c); });
    for (const e of entries) {
      if (e.node) addTree(e.node);
      for (const track of e.clip.tracks) {
        const { nodeName } = THREE.PropertyBinding.parseTrackName(track.name);
        const target = THREE.PropertyBinding.findNode(scene, nodeName);
        if (target) addTree(target);
      }
    }
    scene.traverse((c) => { if (c.isSkinnedMesh) moving.add(c); });

    const controls = [];
    if (entries.length > 1) {
      for (const [ctl, dir] of [[CONTROLS.previous, -1], [CONTROLS.next, 1]]) {
        const o = byName(scene, ctl);
        if (!o) continue;
        o.userData.action = {
          plot: name,
          label: dir < 0 ? 'previous clip' : 'next clip',
          run: () => step(it, dir),
        };
        controls.push(o);
      }
    }
    show(it, 0);
    items.push(it);
    return { controls, moving: [...moving] };
  }

  function show(it, i) {
    const n = it.entries.length;
    const k = ((i % n) + n) % n;
    // stopping the old action hands its bindings back, which restores what it
    // moved, so a clip never starts from the last one's pose
    if (it.action) it.action.stop();
    it.index = k;
    const e = it.entries[k];
    for (const o of it.entries) if (o.node) o.node.visible = false;
    if (e.node) e.node.visible = true;
    it.action = it.mixer.clipAction(e.clip);
    it.action.reset().play();
    it.mixer.update(0);             // pose the first frame now, awake or not
    if (it.plate) {
      drawPlate(it.plate.canvas, e.title, k + 1, n);
      it.plate.map.needsUpdate = true;
    }
    return e;
  }

  // what the visitor's click does; the returned line is what the toast says
  function step(it, dir) {
    const e = show(it, it.index + dir);
    return `${e.title} · ${it.index + 1}/${it.entries.length}${it.name ? ` · ${it.name}` : ''}`;
  }

  function update(dt, playerPos) {
    for (const it of items) {
      if (it.still) continue;
      const d = Math.hypot(it.origin.x - playerPos.x, it.origin.z - playerPos.z);
      if (d > WAKE_RADIUS) continue;
      it.mixer.update(dt);
    }
  }

  function detach(container) {
    for (let i = items.length - 1; i >= 0; i--) {
      if (items[i].container !== container) continue;
      items[i].mixer.stopAllAction();
      items.splice(i, 1);
    }
  }

  // every plot back to its first clip's first frame: the frame a poster
  // shows (scripts/render-posters.mjs), so a poster never depends on how long
  // the page happened to run before the shutter
  function rewind() {
    for (const it of items) show(it, 0);
  }

  return {
    attach,
    update,
    detach,
    rewind,
    /** for checks: what each plot is playing */
    state: () => items.map((it) => ({ plot: it.name, index: it.index, title: it.entries[it.index]?.title,
      clips: it.entries.length, time: it.action?.time ?? 0 })),
    /** for checks: change a plot's clip as a click would */
    step: (name, dir = 1) => {
      const it = items.find((x) => x.name === name);
      return it ? step(it, dir) : null;
    },
    get count() { return items.length; },
  };
}
