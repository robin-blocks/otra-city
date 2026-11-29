// What already stands next door — so the city's own shopfronts never repeat
// a neighbour.
//
// lib/template-shop.mjs draws each shop from its slug, which makes two
// listings different on average and says nothing about the two that happen to
// land side by side: with seven massings, one pair of neighbours in seven
// would still be the same building twice. The lot is known before the shop is
// built (the dry run names it; a rebuild reads the registry), so the builder
// is told which massings and colour schemes are taken on the adjacent lots and
// draws from what is left.
//
// "Adjacent" is geometric, not numeric: lots on the same road, facing the same
// way, one pitch apart. A road numbers odd down one side and even down the
// other only where both sides bear lots, so n ± 2 is not a rule that holds
// everywhere — but two lots twelve metres apart with the same yaw are next to
// each other on every road there is.
const PITCH = 12;          // plot-spec.json `lots.pitch_m`

/** The ids of the lots either side of `lotId`, on its side of its road. */
export function adjacentLots(plat, lotId) {
  const me = plat.lots?.[lotId];
  if (!me) return [];
  const sameWay = (a, b) => Math.abs(Math.atan2(Math.sin(a - b), Math.cos(a - b))) < 0.05;
  return Object.values(plat.lots)
    .filter((l) => l.id !== lotId && l.road === me.road && sameWay(l.yaw, me.yaw) &&
      Math.hypot(l.x - me.x, l.z - me.z) <= PITCH + 0.5)
    .map((l) => l.id);
}

/**
 * `{ massing: [...], scheme: [...] }` — what the template should not draw for
 * the plot on `lotId`.
 *
 * `registry` is slug -> lot id (public/plots/lots.json `lots`); `designOf`
 * returns the stored `template.design` of a slug, or nothing for a plot the
 * city did not build (a hand-built neighbour constrains nobody).
 */
export function avoidFor(plat, registry, designOf, lotId, selfSlug = null) {
  const next = new Set(adjacentLots(plat, lotId));
  const avoid = { massing: [], scheme: [] };
  for (const [slug, id] of Object.entries(registry || {})) {
    if (slug === selfSlug || !next.has(id)) continue;
    const d = designOf(slug);
    if (!d) continue;
    if (d.massing && !avoid.massing.includes(d.massing)) avoid.massing.push(d.massing);
    if (d.scheme && d.scheme !== 'custom' && !avoid.scheme.includes(d.scheme)) avoid.scheme.push(d.scheme);
  }
  return avoid;
}
