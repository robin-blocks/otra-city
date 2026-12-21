import * as THREE from 'three';

// A bounded pool of tumbling paper strips. All active bursts share one draw.
const COUNT = 80;
const COLORS = [0xffcf42, 0xff427e, 0x24efff, 0x88ff76, 0xbaa0ff, 0xfffbeb];

export function blockConfetti(scene) {
  const reduced = matchMedia('(prefers-reduced-motion: reduce)');
  const dummy = new THREE.Object3D();
  const particles = [];
  const color = new THREE.Color();
  let mesh;
  function burst(origin) {
    if (reduced.matches) return;
    if (!mesh) {
      mesh = new THREE.InstancedMesh(new THREE.PlaneGeometry(1, 1),
        new THREE.MeshBasicMaterial({ side: THREE.DoubleSide, toneMapped: false }), COUNT * 4);
      mesh.name = 'block_confetti';
      mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
      mesh.frustumCulled = false;
      mesh.raycast = () => {};
      scene.add(mesh);
    }
    if (particles.length > COUNT * 3) particles.splice(0, particles.length - COUNT * 3);
    for (let i = 0; i < COUNT; i++) {
      const a = i * 2.4, speed = 0.8 + Math.random() * 3;
      particles.push({ origin, age: 0, life: 1.1 + Math.random() * 0.8,
        vx: Math.sin(a) * speed, vz: Math.cos(a) * speed, vy: 1.5 + Math.random() * 3,
        phase: a, spin: 8 + Math.random() * 14, color: COLORS[i % COLORS.length] });
    }
    update(0);
  }
  function update(dt) {
    if (!particles.length) return;
    let n = 0;
    for (const p of particles) {
      const t = p.age += dt;
      // Air drag slows the opening spray. Gravity takes over as it falls.
      const reach = (1 - Math.exp(-2.2 * t)) / 2.2;
      const y = p.origin.y + 0.25 + p.vy * t - 4.9 * t * t;
      if (t >= p.life || y < 0 || reduced.matches) continue;
      dummy.position.set(p.origin.x + p.vx * reach, y, p.origin.z + p.vz * reach);
      dummy.rotation.set(p.phase + p.spin * t, t * 5, p.phase - t * 7);
      const size = Math.min(1, (p.life - t) * 4);
      dummy.scale.set(0.035 * size, 0.075 * size, 1);
      dummy.updateMatrix();
      mesh.setMatrixAt(n, dummy.matrix);
      mesh.setColorAt(n, color.setHex(p.color));
      particles[n++] = p;
    }
    particles.length = mesh.count = n;
    mesh.visible = n > 0;
    mesh.instanceMatrix.needsUpdate = mesh.instanceColor.needsUpdate = true;
  }
  return { burst, update };
}
