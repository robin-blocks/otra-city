// Voxel robot avatar — the default otra.city citizen. Built from boxes to
// match the city aesthetic; parts are pivoted so the walk cycle can swing them.
import * as THREE from 'three';

const C = {
  shell: 0xe9edf6,
  dark: 0x241f38,
  accent: 0xff2d95,
  visor: 0x47f2ff,
  antenna: 0xffdf4d,
};

function part(w, h, d, color, { pivotTop = false, emissive = null, glow = 2.2 } = {}) {
  const geo = new THREE.BoxGeometry(w, h, d);
  if (pivotTop) geo.translate(0, -h / 2, 0); // origin at the joint
  const mat = new THREE.MeshStandardMaterial({
    color,
    roughness: 0.8,
    metalness: 0.05,
    ...(emissive ? { emissive, emissiveIntensity: glow } : {}),
  });
  return new THREE.Mesh(geo, mat);
}

export function createAvatar(accent = null) {
  // accent: optional hex tint for visor/chest — gives each session-anonymous
  // citizen a distinct look without accounts
  const C2 = { ...C };
  if (accent !== null) {
    C2.visor = accent;
    C2.accent = accent;
  }
  const group = new THREE.Group(); // world position = feet, rotation.y = facing
  const body = new THREE.Group(); // bobs + leans while walking
  group.add(body);

  const legL = part(0.16, 0.42, 0.2, C.dark, { pivotTop: true });
  const legR = legL.clone();
  legL.position.set(-0.11, 0.42, 0);
  legR.position.set(0.11, 0.42, 0);

  const torso = part(0.44, 0.5, 0.26, C.shell);
  torso.position.y = 0.67;
  const chest = part(0.1, 0.1, 0.03, C.dark, { emissive: C2.accent });
  chest.position.set(0, 0.72, 0.14);

  const armL = part(0.13, 0.44, 0.17, C.dark, { pivotTop: true });
  const armR = armL.clone();
  armL.position.set(-0.3, 0.9, 0);
  armR.position.set(0.3, 0.9, 0);

  const head = part(0.34, 0.3, 0.3, C.shell);
  head.position.y = 1.08;
  const visor = part(0.24, 0.09, 0.03, C.dark, { emissive: C2.visor });
  visor.position.set(0, 1.1, 0.16);

  const antenna = new THREE.Group();
  const stem = part(0.03, 0.14, 0.03, C.dark);
  stem.position.y = 0.07;
  const tip = part(0.08, 0.08, 0.08, C.dark, { emissive: C.antenna, glow: 1.6 });
  tip.position.y = 0.18;
  antenna.add(stem, tip);
  antenna.position.y = 1.23;

  const neck = new THREE.Group();
  neck.position.y = 0.93;
  for (const mesh of [head, visor, antenna]) {
    mesh.position.y -= neck.position.y;
    neck.add(mesh);
  }
  group.add(legL, legR);
  body.add(torso, chest, armL, armR, neck);

  // One stride per 0.84 m at walking pace. The supporting foot travels
  // backwards at ground speed while the free foot swings forward.
  let phase = 0;
  function plant(leg, t, amp, hip) {
    const swing = t >= 0.5;
    const u = (t % 0.5) * 2;
    const z = 0.21 * amp * (swing ? -Math.cos(Math.PI * u) : 1 - 2*u);
    const clearance = swing ? 0.085 * amp * Math.sin(Math.PI*u) ** 2 : 0;
    const angle = Math.atan2(-z, hip - clearance);
    leg.position.y = hip;
    leg.rotation.x = angle;
    // Include the depth of the rotated box so its lower corner stays clear.
    leg.scale.y = (hip - clearance - 0.1 * Math.abs(Math.sin(angle))) / (0.42 * Math.cos(angle));
  }
  function update(dt, speed, time, glance = 0) {
    const amp = Math.min(1, speed / 0.85);
    phase = (phase + dt * Math.min(speed, 2.35) / 0.84) % 1;
    const beat = Math.cos(phase * Math.PI * 2) * amp;
    const rise = 0.023 * (amp - Math.abs(beat));
    plant(legL, phase, amp, 0.42 + rise);
    plant(legR, (phase + 0.5) % 1, amp, 0.42 + rise);
    armL.rotation.x = beat * 0.36;
    armR.rotation.x = -armL.rotation.x;
    body.position.y = rise;
    body.rotation.x = 0.035 * amp;
    body.rotation.z = 0.019 * Math.sin(phase * 2 * Math.PI) * amp;
    neck.rotation.y = glance;
    antenna.rotation.z = Math.sin(time * 2.2) * 0.07 + beat * 0.08;
  }

  return {
    group,
    update,
    // The local camera looks through the whole avatar, including anything
    // attached later (the carried block). The broadcast restores this group.
    setFirstPerson(on) {
      group.visible = !on;
    },
  };
}
