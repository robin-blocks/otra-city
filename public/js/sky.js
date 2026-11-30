// The city's sky: somewhere for a sightline to end.
//
// Background and fog were one flat near-black (0x0a0817), so every view down
// a street ended in nothing and the city read as a lit table in a dark room.
// This is one dome and one small shader:
//
//   Glow      the horizon is lifted by the town's own light and falls away to
//             a dark zenith — the sky a neon street actually has.
//   Skyline   a ring of distant towers with lit windows, drawn from a hash of
//             the compass bearing. Otra is a district of something larger.
//   Stars     few, and only high up, where the glow has let go of the sky.
//
// The fog takes the horizon's colour (`sky.fog`), so a far lot fades INTO the
// glow instead of to black, and the ground meets the sky without a seam: at
// and below the horizon the dome is exactly the fog colour.
//
// Cost: one draw call, no texture, no light. It is drawn after the opaque
// scene with the depth test on, so the shader only runs on pixels where sky
// is actually visible — between buildings that is very few.
//
// Everything is a function of direction alone — no clock — so a headless frame
// is the same frame every run. Blocky on purpose: windows and stars are
// several pixels across, which is this city's grain and also what keeps them
// from shimmering as the camera turns.
//
// Page-only (index.html). broadcast.html has its own television night in
// js/broadcast-night.js and is not touched by this.
import * as THREE from 'three';

export const SKY = {
  // linear, scene-referred: these go through the same ACES pass as the street
  horizon: new THREE.Color().setRGB(0.034, 0.014, 0.052),
  mid: new THREE.Color().setRGB(0.012, 0.008, 0.032),
  zenith: new THREE.Color().setRGB(0.003, 0.003, 0.011),
};

export function createCitySky() {
  const material = new THREE.ShaderMaterial({
    uniforms: {
      uHorizon: { value: SKY.horizon.clone() },
      uMid: { value: SKY.mid.clone() },
      uZenith: { value: SKY.zenith.clone() },
    },
    vertexShader: /* glsl */`
      varying vec3 vDir;
      void main() {
        vDir = position;
        // rotation only: the dome is centred on the camera wherever it stands
        vec4 p = projectionMatrix * vec4(mat3(modelViewMatrix) * position, 1.0);
        gl_Position = p.xyww;                         // on the far plane: behind everything
      }`,
    fragmentShader: /* glsl */`
      uniform vec3 uHorizon, uMid, uZenith;
      varying vec3 vDir;
      float hash1(float n) { return fract(sin(n * 127.1) * 43758.5453); }
      float hash2(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
      float hash3(vec3 p) { return fract(sin(dot(p, vec3(127.1, 311.7, 74.7))) * 43758.5453); }
      void main() {
        vec3 d = normalize(vDir);
        float h = d.y;                                // sine of the elevation
        float up = clamp(h, 0.0, 1.0);
        vec3 col = mix(uHorizon, uMid, smoothstep(0.0, 0.2, up));
        col = mix(col, uZenith, smoothstep(0.12, 0.75, up));

        // stars: one lit cell in a few hundred, on a grid in direction space
        vec3 cell = floor(d * 300.0);
        float star = step(0.9978, hash3(cell));
        col += star * (0.25 + 0.75 * hash3(cell + 3.1)) * vec3(0.55, 0.6, 0.8) * smoothstep(0.14, 0.4, h);

        // the skyline: towers on a compass grid, two widths so it has rhythm
        float az = atan(d.z, d.x);
        float tower = floor(az * 40.0);
        float block = floor(az * 9.0);
        float top = 0.010 + 0.060 * pow(hash1(tower), 2.4) + 0.022 * hash1(block + 71.0);
        if (h > 0.0 && h < top) {
          vec2 win = vec2(floor(az * 160.0), floor(h * 330.0));
          float lit = step(0.84, hash2(win + tower));
          vec3 lamp = mix(vec3(1.0, 0.72, 0.38), vec3(0.3, 0.9, 1.0), step(0.82, hash2(win + 9.0)));
          vec3 body = uHorizon * 0.16 + lit * lamp * 0.16;
          // aerial perspective: a tower's foot is lost in the same haze the street is
          col = mix(uHorizon, body, smoothstep(0.0, 0.012, h));
        }
        if (h <= 0.0) col = uHorizon;                  // below the horizon: the fog, exactly

        gl_FragColor = vec4(col, 1.0);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }`,
    side: THREE.BackSide,
    depthWrite: false,
    depthTest: true,
    fog: false,
  });
  const mesh = new THREE.Mesh(new THREE.SphereGeometry(1, 32, 16), material);
  mesh.name = 'city-sky';
  mesh.frustumCulled = false;
  // After the opaque scene, so early-z rejects every covered pixel. Glass and
  // anything else transparent is a later list and still draws over it.
  mesh.renderOrder = 1000;
  // Sky is not matter: the shimmer probe, the click ray and every collider
  // test must pass straight through a one-metre sphere at the origin.
  mesh.raycast = () => {};
  return { mesh, fog: SKY.horizon.clone() };
}
