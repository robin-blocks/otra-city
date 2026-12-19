// A shared lot's grid, in blocks of 0.5 m: 20 wide, 20 deep and 120 high
// (Robin raised it from 24 to 120 on 2026-12-19). In a file of its own so
// that js/logo-blocks.js can say how high a lot goes: it can't import
// js/shared-lot.js, which imports it, without a loop.
// The height is lib/shared-lot.mjs's H: change both together
// (scripts/build-check.mjs checks they agree).
export const LOT_GRID = { w: 20, h: 120, d: 20, half: 5 };
