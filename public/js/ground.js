// The ground's share of the night: wet asphalt, and the city's light lying on it.
//
// The road is the largest thing in almost every frame and it used to be a
// void. Two measurements, on the 36-lot city, say why:
//
//   Albedo   asphalt 0x17161c is 0.9% reflective in linear light and was
//            roughness 0.92. A 40 cd lamp 3.4 m overhead put 0.010 on it —
//            nothing — and a matte surface has no highlight to show instead.
//   Reach    the light pool (js/lights.js) keeps the 8 nearest sources live,
//            on purpose. So of 148 sources, 140 lit nothing: past about 25 m
//            the shopfronts hung over a black floor.
//
// Neither is fixed by more light, which is the one thing this client cannot
// afford. Both are fixed in the ground's own shader, for texture lookups:
//
//   Wet      up-facing ground gets a roughness field from a tiling noise:
//            damp over most of it, standing water in patches. The lights that
//            were ALREADY running per fragment now leave streaks, because a
//            smooth surface has a specular lobe and a matte one does not. No
//            light is added; the highlight was always in the BRDF.
//   Glow     every registered light source, live or parked, and every
//            shopfront's accent colour is drawn once into a top-down map of
//            the city, and the ground adds it as emitted light. The whole
//            street has pools of colour for one more lookup, and walking never
//            changes it — it is baked, so nothing pops as the pool retargets.
//
// Cost: three texture samples on ground fragments. No draw call, no light, no
// pass, and nothing compiles after boot (the walkthrough's "walking never
// recompiles" check covers it). The glow is NOT physical — at 0.9% albedo a
// physical bounce is invisible, which was the problem — it is the wet road
// showing the city back, at a gain chosen by eye.
//
// Opt-in per page: roads.js and street.js take the `surface` function from
// here and index.html passes it. The broadcast and venue pages do not, so
// their ground is exactly what their checks measured.
import * as THREE from 'three';

const NOISE_PX = 256;
const BROAD_M = 30;       // metres one tile of the puddle field covers
const FINE_M = 6.5;       // ... and of the fine breakup
const MAP_PX = 1024;      // the light map's long side; a pool is 6-10 m of soft falloff, so 0.3 m a texel is plenty
const MAP_PAD_M = 16;

// How wet. Roughness of the damp surface, of standing water, and where in the
// noise field water starts to stand (the field is bell-shaped around 0.5).
const DAMP = 0.36;
const PUDDLE = 0.2;
const PUDDLE_AT = [0.52, 0.6];
const GLOW = 0.7;          // light-map gain on damp ground
const GLOW_PUDDLE = 0.5;   // extra in standing water: a puddle shows the sign above it

// Seeded, so a headless frame is the same frame every run (the walkthrough
// and the posters depend on that; Math.random would make the road a new road
// each load).
function mulberry32(a) {
  return () => {
    a |= 0; a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

// Tileable value noise: a lattice of `period` random values wrapped at the
// edge, smoothly interpolated. Summed over octaves into one channel.
function fbm(rand, periods) {
  const out = new Float32Array(NOISE_PX * NOISE_PX);
  let amp = 1;
  let total = 0;
  for (const P of periods) {
    const lattice = new Float32Array(P * P);
    for (let i = 0; i < lattice.length; i++) lattice[i] = rand();
    const at = (ix, iy) => lattice[(iy % P) * P + (ix % P)];
    for (let y = 0; y < NOISE_PX; y++) {
      const fy = (y / NOISE_PX) * P;
      const y0 = Math.floor(fy);
      const ty = fy - y0;
      const sy = ty * ty * (3 - 2 * ty);
      for (let x = 0; x < NOISE_PX; x++) {
        const fx = (x / NOISE_PX) * P;
        const x0 = Math.floor(fx);
        const tx = fx - x0;
        const sx = tx * tx * (3 - 2 * tx);
        const a = at(x0, y0) + (at(x0 + 1, y0) - at(x0, y0)) * sx;
        const b = at(x0, y0 + 1) + (at(x0 + 1, y0 + 1) - at(x0, y0 + 1)) * sx;
        out[y * NOISE_PX + x] += (a + (b - a) * sy) * amp;
      }
    }
    total += amp;
    amp *= 0.5;
  }
  for (let i = 0; i < out.length; i++) out[i] /= total;
  return out;
}

// R: where water stands (broad). G: fine breakup of the damp surface.
function noiseTexture() {
  const rand = mulberry32(0x07a2c17);
  const broad = fbm(rand, [4, 8, 16, 32]);
  const fine = fbm(rand, [8, 16, 32, 64]);
  const data = new Uint8Array(NOISE_PX * NOISE_PX * 4);
  for (let i = 0; i < broad.length; i++) {
    data[i * 4] = Math.round(broad[i] * 255);
    data[i * 4 + 1] = Math.round(fine[i] * 255);
    data[i * 4 + 3] = 255;
  }
  const t = new THREE.DataTexture(data, NOISE_PX, NOISE_PX, THREE.RGBAFormat);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.magFilter = THREE.LinearFilter;
  // the road is seen at a grazing angle for most of its length: without mips
  // the far end of the field aliases into sparkle under every lamp
  t.minFilter = THREE.LinearMipmapLinearFilter;
  t.generateMipmaps = true;
  t.anisotropy = 4;
  t.needsUpdate = true;
  return t;
}

// What a light `h` metres up puts on a flat floor `r` metres from the point
// below it, relative to straight down: inverse square and Lambert's cosine.
const falloff = (r, h) => Math.pow(1 + (r / h) * (r / h), -1.5);

const VERT_DECL = 'varying vec3 vCity;';
// World xz for the lookups, and how much this fragment faces up: kerb faces
// and the sides of a pavement are not road, and stay as authored.
const VERT_BODY = /* glsl */`
  {
    vec4 cityPos = vec4(transformed, 1.0);
    vec3 cityNormal = objectNormal;
    #ifdef USE_INSTANCING
      cityPos = instanceMatrix * cityPos;
      cityNormal = mat3(instanceMatrix) * cityNormal;
    #endif
    cityPos = modelMatrix * cityPos;
    cityNormal = normalize(mat3(modelMatrix) * cityNormal);
    vCity = vec3(cityPos.xz, max(cityNormal.y, 0.0));
  }`;
const FRAG_DECL = /* glsl */`
  varying vec3 vCity;
  uniform sampler2D uCityLight;
  uniform sampler2D uCityNoise;
  uniform vec4 uCityRect;
  uniform float uCityWet;`;
const FRAG_ROUGH = /* glsl */`
  float cityBroad = texture2D(uCityNoise, vCity.xy * ${(1 / BROAD_M).toFixed(5)}).r;
  float cityFine = texture2D(uCityNoise, vCity.yx * ${(1 / FINE_M).toFixed(5)} + 0.37).g;
  float cityPuddle = smoothstep(${PUDDLE_AT[0].toFixed(3)}, ${PUDDLE_AT[1].toFixed(3)}, cityBroad + (cityFine - 0.5) * 0.12);
  float cityWet = uCityWet * vCity.z;
  roughnessFactor = mix(roughnessFactor,
    mix(${DAMP.toFixed(3)} + (cityFine - 0.5) * 0.3, ${PUDDLE.toFixed(3)}, cityPuddle), cityWet);`;
const FRAG_GLOW = /* glsl */`
  totalEmissiveRadiance += texture2D(uCityLight, (vCity.xy - uCityRect.xy) * uCityRect.zw).rgb
    * cityWet * (${GLOW.toFixed(3)} + ${GLOW_PUDDLE.toFixed(3)} * cityPuddle);`;

function inject(src, anchor, add, where) {
  if (!src.includes(anchor)) {
    // three renamed a chunk: say so once, loudly, instead of shipping a dry road
    console.warn(`otra.city ground: shader chunk ${anchor} not found (${where}); the wet road is off`);
    return src;
  }
  return src.replace(anchor, `${anchor}\n${add}`);
}

/**
 * const ground = createCityGround();
 * roads use ground.surface(material)            // patch a ground material, returns it
 * ground.bake({ sources, accents })              // draw the light map; call again when the set changes
 */
export function createCityGround() {
  const black = new THREE.DataTexture(new Uint8Array([0, 0, 0, 255]), 1, 1, THREE.RGBAFormat);
  black.needsUpdate = true;
  // One object each, shared by every patched material: a bake swaps the map
  // for all of them by writing one `.value`.
  const shared = {
    uCityLight: { value: black },
    uCityNoise: { value: noiseTexture() },
    uCityRect: { value: new THREE.Vector4(0, 0, 1, 1) },
  };
  const stat = { materials: 0, bakes: 0, sources: 0, accents: 0, size: [1, 1], metres: [0, 0] };

  /** `wet` 0..1: how much of the treatment this surface takes (a pavement drains better than a road). */
  function surface(material, { wet = 1 } = {}) {
    material.onBeforeCompile = (shader) => {
      Object.assign(shader.uniforms, shared, { uCityWet: { value: wet } });
      let v = shader.vertexShader;
      v = inject(v, '#include <common>', VERT_DECL, 'vertex');
      v = inject(v, '#include <project_vertex>', VERT_BODY, 'vertex');
      let f = shader.fragmentShader;
      f = inject(f, '#include <common>', FRAG_DECL, 'fragment');
      f = inject(f, '#include <roughnessmap_fragment>', FRAG_ROUGH, 'fragment');
      f = inject(f, '#include <emissivemap_fragment>', FRAG_GLOW, 'fragment');
      shader.vertexShader = v;
      shader.fragmentShader = f;
    };
    // one program for every wet surface, and never the stock one
    material.customProgramCacheKey = () => 'otra-city-ground';
    material.needsUpdate = true;
    stat.materials += 1;
    return material;
  }

  // One soft pool, additive. `peak` 0..1 is its brightness at the centre.
  function pool(ctx, u, v, radiusPx, color, peak, shape) {
    const c = color.clone().convertLinearToSRGB();
    const rgb = [c.r, c.g, c.b].map((q) => Math.round(THREE.MathUtils.clamp(q, 0, 1) * 255)).join(',');
    const g = ctx.createRadialGradient(u, v, 0, u, v, radiusPx);
    for (const [t, a] of shape) g.addColorStop(t, `rgba(${rgb},${(a * peak).toFixed(4)})`);
    ctx.fillStyle = g;
    ctx.fillRect(u - radiusPx, v - radiusPx, radiusPx * 2, radiusPx * 2);
  }

  /**
   * sources  the light pool's records ({ position, color, intensity }) — all
   *          of them, lit or parked: that is the point
   * accents  [{ x, z, color, radius?, strength? }] — a shopfront's own colour
   *          on the pavement outside it; a sign is not a light source in the
   *          pool, but it is the colour the street should carry
   */
  function bake({ sources = [], accents = [] } = {}) {
    const pts = [...sources.map((s) => [s.position.x, s.position.z]), ...accents.map((a) => [a.x, a.z])];
    if (!pts.length) return;
    let minX = Infinity, maxX = -Infinity, minZ = Infinity, maxZ = -Infinity;
    for (const [x, z] of pts) {
      minX = Math.min(minX, x); maxX = Math.max(maxX, x);
      minZ = Math.min(minZ, z); maxZ = Math.max(maxZ, z);
    }
    // the pad is wider than any pool, so the map's edge texels are black and
    // clamping outside it is the unlit ground it should be
    minX -= MAP_PAD_M; maxX += MAP_PAD_M; minZ -= MAP_PAD_M; maxZ += MAP_PAD_M;
    const w = maxX - minX;
    const h = maxZ - minZ;
    const k = MAP_PX / Math.max(w, h);
    const canvas = document.createElement('canvas');
    canvas.width = Math.max(2, Math.ceil(w * k));
    canvas.height = Math.max(2, Math.ceil(h * k));
    const ctx = canvas.getContext('2d');
    ctx.fillStyle = '#000';
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    ctx.globalCompositeOperation = 'lighter';

    for (const s of sources) {
      const height = Math.max(1.5, s.position.y);
      const radius = Math.min(MAP_PAD_M - 1, height * 2.8);
      // gradient stops follow the real falloff, eased to zero at the rim
      const shape = [0, 0.12, 0.25, 0.4, 0.6, 0.8, 1].map((t) => [t, falloff(t * radius, height) * (1 - t * t)]);
      // brightness saturates: a 40 cd lamp and a 15 cd shop light both read
      // as "lit"; only a token fixture reads dim
      const peak = 0.6 * (1 - Math.exp(-s.intensity / 6));
      pool(ctx, (s.position.x - minX) * k, (s.position.z - minZ) * k, radius * k, s.color, peak, shape);
    }
    const soft = [[0, 1], [0.3, 0.55], [0.6, 0.18], [1, 0]];
    for (const a of accents) {
      pool(ctx, (a.x - minX) * k, (a.z - minZ) * k, (a.radius ?? 6.5) * k, new THREE.Color(a.color), a.strength ?? 0.5, soft);
    }

    // A new texture each bake: the map's size follows the city's bounds, and
    // a texture's storage cannot be resized once it has been uploaded.
    const tex = new THREE.CanvasTexture(canvas);
    tex.colorSpace = THREE.SRGBColorSpace;
    tex.flipY = false;                 // v runs with +z, the way the shader computes it
    tex.generateMipmaps = false;
    tex.minFilter = THREE.LinearFilter;
    const old = shared.uCityLight.value;
    shared.uCityLight.value = tex;
    shared.uCityRect.value.set(minX, minZ, 1 / w, 1 / h);
    if (old !== black) old.dispose();
    stat.bakes += 1;
    stat.sources = sources.length;
    stat.accents = accents.length;
    stat.size = [canvas.width, canvas.height];
    stat.metres = [+w.toFixed(1), +h.toFixed(1)];
  }

  return { surface, bake, stats: () => ({ ...stat }) };
}
