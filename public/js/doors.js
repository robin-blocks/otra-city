// Sliding doors and gates: the one controller for a plot's door_panel_L/R
// and a venue's gate panels. A pair slides apart in local X over `duration`
// when SOMEBODY is within `open` metres and closes again beyond `close`.
//
// Somebody, not you: `update` takes every position the city knows about —
// the visitor and every peer presence is rendering — because a door that
// only opens for the local player leaves everyone else walking through
// closed glass, which is what the city looked like.
// Panels keep their authored base position, so a gate authored off-centre
// (or a plot door at the identity) both work.
import * as THREE from 'three';

const ease = (t) => (t < 0.5 ? 2 * t * t : 1 - (-2 * t + 2) ** 2 / 2);

export function createDoorSystem() {
  const doors = new Map();
  return {
    add(id, { left, right, at, slide = 1.2, open = 2.4, close = 3.1, duration = 0.7 }) {
      // a walk plans through a door, not round it: it opens as you come
      // (js/player.js clearWay)
      left.userData.door = right.userData.door = true;
      doors.set(id, {
        left, right, at: at.clone(), slide, open, close, duration,
        open01: 0, target: 0, baseL: left.position.x, baseR: right.position.x,
      });
    },
    remove(id) {
      const d = doors.get(id);
      if (!d) return;
      d.left.position.x = d.baseL;
      d.right.position.x = d.baseR;
      doors.delete(id);
    },
    update(dt, who) {
      const people = Array.isArray(who) ? who : [who];
      for (const d of doors.values()) {
        let dist = Infinity;
        for (const p of people) dist = Math.min(dist, Math.hypot(p.x - d.at.x, p.z - d.at.z));
        d.target = dist < d.open ? 1 : dist > d.close ? 0 : d.target;
        d.open01 = THREE.MathUtils.clamp(d.open01 + Math.sign(d.target - d.open01) * (dt / d.duration), 0, 1);
        const e = ease(d.open01);
        d.left.position.x = d.baseL - d.slide * e;
        d.right.position.x = d.baseR + d.slide * e;
      }
    },
    state() { return [...doors].map(([id, d]) => ({ id, open: +d.open01.toFixed(2) })); },
    get count() { return doors.size; },
    // where a door stands (its marks, js/marks.js), or null if it isn't up
    at: (id) => doors.get(id)?.at || null,
  };
}
