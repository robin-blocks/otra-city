// The city's bloom: neon glows, and a screen stays a screen.
//
// The pass was already in the frame and already paid for — five blurred mips
// and a composite, the first thing perfguard.js names as expensive — but at
// strength 0.12 and a LUMINANCE threshold of 1.0 it lit almost nothing. The
// city caps emissive at a peak of 1.2 (EMISSIVE_PEAK), and luminance weighs
// the channels 0.30 / 0.59 / 0.11: a pure red sign at the cap is 0.36, magenta
// 0.50, cyan 0.84. Only near-white lamp heads and the stadium's floods ever
// cleared 1.0, so a street of neon had no halo on anything coloured.
//
// Lowering a luminance threshold fixes the wrong thing first: the brightest
// luminance on the street is a white web page on a shop's screen, and it hazes
// over long before a red tube starts to glow. So the bright-pass here is
// replaced, and nothing else:
//
//   Peak, not luminance   brightness is the largest channel, so a saturated
//                         sign counts for what it is. Hue no longer decides
//                         who glows.
//   Excess, not all of it only what is ABOVE the threshold blooms, through a
//                         soft knee. A screen's white (1.0, an unlit basic
//                         material) is 0.15 over; a sign at the cap is 0.35
//                         over; a lit wall is under the knee and adds nothing.
//                         So text on a board keeps its edges.
//
//   Halo, not haze       the pass blurs five mips and by default weighs them
//                         about equally, so the widest — a blur most of the
//                         screen across — lays a milky veil over the whole
//                         frame. Night has to stay black between the signs,
//                         so the two widest mips are all but switched off.
//                         This is also what keeps /preview's readability
//                         measure honest (js/poster-frame.js counts pixels
//                         above 0.02 linear): measured on 12 plots, a veil
//                         moved it by +16 points on average and carried two
//                         dark plots over the "empty frame" floor on haze
//                         alone; halos move it +3, by light a visitor sees.
//
// Same passes, same targets, same cost as before: one fragment shader swapped
// for another of the same size. Shared by the city and by /preview, which
// promises a builder the city's night — a plot must glow in the preview the
// way it will on the street. The broadcast pages keep their own grade
// (docs/broadcast/LOOK.md) and do not use this.
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';

export const BLOOM = {
  strength: 0.7,
  radius: 0,         // the pass's own mip mix, left at "tightest"; `mips` does the shaping
  threshold: 0.9,    // on the largest channel, scene-referred (before ACES)
  knee: 0.3,         // the soft start below the threshold: nothing under 0.6 blooms
  // weight of each blurred mip, tightest first (on top of the pass's own
  // 1.0 / 0.8 / 0.6 / 0.4 / 0.2)
  mips: [1, 0.7, 0.3, 0.08, 0],
};

// The soft-knee curve is the common one (Unity's and Unreal's prefilters):
// zero below threshold - knee, `peak - threshold` above threshold + knee, a
// quadratic joining them.
const BRIGHT_PASS = /* glsl */`
  uniform sampler2D tDiffuse;
  uniform float luminosityThreshold;
  uniform float smoothWidth;
  varying vec2 vUv;
  void main() {
    vec3 c = texture2D(tDiffuse, vUv).rgb;
    float peak = max(c.r, max(c.g, c.b));
    float soft = clamp(peak - luminosityThreshold + smoothWidth, 0.0, 2.0 * smoothWidth);
    soft = soft * soft / (4.0 * smoothWidth + 1e-4);
    float excess = max(soft, peak - luminosityThreshold);
    gl_FragColor = vec4(c * (excess / max(peak, 1e-4)), 1.0);
  }`;

/** An UnrealBloomPass with the city's bright-pass and settings. `size`: a Vector2. */
export function createCityBloom(size, { strength = BLOOM.strength, radius = BLOOM.radius, threshold = BLOOM.threshold, knee = BLOOM.knee, mips = BLOOM.mips } = {}) {
  const pass = new UnrealBloomPass(size, strength, radius, threshold);
  mips.forEach((w, i) => pass.bloomTintColors[i].setScalar(w));
  // The pass copies `pass.threshold` into luminosityThreshold every frame and
  // leaves smoothWidth alone, so the stock uniforms carry both numbers and
  // perfguard's `bloom.enabled` switch works as it always has.
  pass.materialHighPassFilter.fragmentShader = BRIGHT_PASS;
  pass.materialHighPassFilter.needsUpdate = true;
  pass.highPassUniforms.smoothWidth.value = knee;
  return pass;
}
