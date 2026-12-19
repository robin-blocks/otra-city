# The map — architecture (v0.1, 2026-09-03)

## 1. Vocabulary

- **Map** — `public/city/map.json`, authored by hand. Named nodes (2-D
  points), **roads** (a chain of nodes walked first to last, with width,
  pavement, dashes, lamp spacing and which sides bear lots), roundabouts,
  plazas (`aprons`), bays, crossings, signs, bollards, the spawn and the city
  centre.
- **Segment** — one node pair of a chain. Trimmed at each end by the
  roundabout there (by its `outer_r`). "Left" and "right" are the walk's sides.
- **Plat** — `public/city/lots.json`, generated: every lot the map affords.
  A **lot** is `{ id, road, n, address, x, z, yaw }` — a 10 × 10 m envelope
  centred `pavement + width/2 + 5` off its road's axis, its front facing the
  road. `yaw` is the plot container's `rotation.y`.
- **Registry** — `public/plots/lots.json`: `{ slug: lotId }`. Written once per
  plot, never moved.
- **Manifest** — `public/plots/index.json`: claimed lots (plot.json fields +
  the lot's geometry + glb/base/poster) and `vacant[]` (every unclaimed lot,
  in default-allocation order, each with its claim url).
- **Set-aside road** — one with `lots.by_request` in the map. Its lots are
  platted, drawn, addressed and claimable as usual, but `rankFree` sorts them
  behind every other street, so they are never allocated to a claim that named
  no lot. This is how a street is held for an event; `reserved` is the other
  tool and stops lots existing at all.
- **Square** — an apron with lots round it rather than along a road: Central
  Plaza (2026-12-17), 40 × 40 m of paving at pavement height where the city
  holds its events. The lots belong to the road that leads in, whose
  `lots.square` names the apron and `lots.around` lists each lot by the edge
  it stands on and where along it (`{ n, edge, at }`; `n` is the address,
  written down, so reordering never renumbers). A lot stands outside its edge,
  front on the edge, facing in; its standing point and board are on the
  paving. The apron may carry `lamps` (`[x, z]`, street lamps), a `totem`
  (`{ at, lines, color }`) and a `glow` (the warm wash baked into the ground
  so the middle is not the one dark place). The middle stays open: nothing
  the city puts up stands more than 6 m inside an edge (map check).
- **First road** — one with `lots.first`, the opposite of `by_request`:
  `rankFree` sorts its free lots before every other street's, in address
  order, so every new listing of any category, template or custom, is offered
  one until all are taken (`pickLot` answers `first`); and anyone may ask for
  one of its lots by id (`openToAsk`), not only the city's own plots. Central
  Plaza's road is first.
- **Finished road** — `grow: false`: city growth never continues it, never
  hangs a junction on its end, and keeps every new road 2 m clear of the
  square it leads to, paving, lots and yards (`squareFootprints`).
- **Address** — `<n> <Road Name>`; **id** — `<road id>-<n>`. Numbers count
  slots from the chain's first node: left odd / right even when both sides
  bear lots, consecutive when one does. A slot a junction swallows leaves a
  gap. A road may set a slot phase per segment (`lots.from_m`) so each side's
  lots centre on what they face.

## 2. Subsystems

| subsystem | file | responsibility |
|---|---|---|
| Map geometry | `public/js/city-map.mjs` | The one implementation of: segments and trims, the plat, lamp positions (road, roundabout, bay), roundabout arcs, name-plate positions (both ends of every segment, one on a short close, repeaters on long segments where a right-kerb lamp stands), dead ends, the walkable fence and its point test. Imports nothing. Node and the browser import the same file. |
| Walkable fence | `fenceShapes` + `fenceInfill` | Road corridors, roundabouts, plazas, bays, lots (with a `LOT_YARD` alley behind), venues — and then the CLOSING of all of it. A gap between two built things narrower than `2 * FENCE_FILL` fills in and becomes walkable; a straight edge with nothing beyond it does not move. That is what makes a gap between two buildings a route to the next street. The infill is one more shape (`kind: 'mask'`), so every caller of `fenceContains` gets it without knowing. **Not a wall since 2026-12-19** (Polydance OTRA-1): the player has no bounds on the city page, so a visitor walks anywhere nothing solid stops them, out past the last lot if they like, and the fog is the edge. The fence is the city's footprint: minimap and plan ground, ground-plane and far-plane size, and what the map check and the walkthrough hold arrivals and "Walk there" routes to. |
| Plat | `scripts/build-map.mjs` | `map.json` → `lots.json`. `--check` fails on a stale plat, and on any edit that moves (against the registry's `placed` record) or removes a lot the registry holds. |
| Manifest | `scripts/build-manifest.mjs` | Plat + registry + every `plot.json` → `index.json`; allocates lots (requested if free, else the first lot `rankFree` offers); writes the registry back. |
| Map check | `scripts/map-check.mjs` | Deterministic invariants (plat, registry incl. `placed`, manifest, fence continuity along roads / around roundabouts / spawn→every lot, the yard behind every lot and that rows backing onto each other meet, clearance of every spawn point from every lamp, plate post, sign, bollard, board and totem, no post on a post, nothing the city puts up standing on a lot; for a square: every listed lot stands, fronts the square and faces in, its middle is open, a "Walk there" to each of its lots keeps clear of what stands in it, and no road crosses it or carries on from the road into it). |
| World | `public/js/world.js` | Loads map, plat, venues; builds the fence via `fenceShapes`; `contains(x,z)` (on the city's footprint, not the player's bound), `reach`, fog/far presets, spawn, `lotById`. The page's ground plane is centred on the city and follows a visitor who walks further than `reach` out, so its edge stays in the fog. |
| Roads | `public/js/roads.js` | Renders every road from the map (asphalt, pavements, instanced dashes/lamps/bollards/stripes, roundabouts with bands and totems, plazas, a square's lamps and totem, bays, crossings, directional signs, **name plates**, dead-end kerbs). Registers lamp light sources with the pool, and hands the page a square's ground-glow wash (`accents`). |
| Street | `public/js/street.js` | Lot furniture only: an info board for every lot, claimed or vacant, a blade sign with the name over every claimed lot's board, and a vacant lot's pad, strips, posts and marker — all instanced, board and blade faces in shared atlases. |
| Client | `public/index.html` | Places plots by `x, z, yaw`; spawns (`/`, `/s/<slug>`, `/lot/<id>`, `/stadium`); resolves clicks on merged boards; `window.__city.lots/vacant/map`. |
| Fixture | `public/map.html` | The plan view: roads, lots (claimed/vacant), lamps, plates, a square's name and totem, spawn, fence sampling. Deterministic; `window.__map`. |
| Routes | `public/js/route.mjs` | "Walk there": nearest point on a road, Dijkstra over nodes, round roundabouts, off to the spot. Inside a square, straight across it; any leg in a square steps round its totem. |
| API | `api/submit.mjs`, `api/plot-status.mjs`, `lib/validate-plot.mjs` | `plot.lot` format check; dry-run `lot` line (free / held / unknown / kept on update / default); status `position` = lot geometry + address. |

Dependency direction: `city-map.mjs` ← everything. `world.js` ← `roads.js`,
`street.js`, `index.html`. Scripts ← `city-map.mjs` only.

## 3. Data

### `public/city/map.json` (authored)

```json
{
  "spawn": { "x": -20, "z": 0, "yaw": 1.5708 }, "centre": [0, 0],
  "lot_pitch": 12, "lot_margin": 1,
  "nodes": { "rb": [60, 0], "blvd_w": [-54, 0], "nw": [60, 46], ... },
  "roads": [
    { "id": "boulevard", "name": "Singularity Boulevard", "nodes": ["rb", "blvd_w"],
      "width": 8, "pavement": 2.5, "dashes": true, "lamps_every": 12, "lit": true,
      "lots": { "sides": ["left", "right"], "from_m": 24 } },
    { "id": "north", "name": "Claude Terrace", "sub": "r/ClaudeAI", "nodes": ["nw", "ne"],
      "lots": { "sides": ["left"], "from_m": 22 } },
    { "id": "northwest", "name": "Frontier Mews", "nodes": ["nw", "nw_w"],
      "lots": { "sides": ["left", "right"], "from_m": 24, "by_request": true } },
    { "id": "coach_n", "name": null, "nodes": ["nw", "bay_n"], "lots": null },
    { "id": "central-plaza", "name": "Central Plaza", "nodes": ["boulevard_end", "central_plaza"], "grow": false,
      "lots": { "square": "central_plaza", "first": true,
                "around": [ { "n": 1, "edge": "south", "at": -85 }, { "n": 2, "edge": "west", "at": 42 }, ... ] } }
  ],
  "roundabouts": [ { "id": "rb", "at": "rb", "island_r": 4, "outer_r": 9, "pavement": 2.5, "lamps": 4, "lit": true, "totem": {...} } ],
  "aprons": [ { "id": "north_plaza", "min": [66.5, 23], "max": [133.5, 39.5], "height": 0.25 },
    { "id": "central_plaza", "name": "Central Plaza", "min": [-92, 34], "max": [-52, 74], "height": 0.3,
      "lamps": [[-78, 73.7], ...], "totem": { "at": [-80, 38.5], "lines": ["CENTRAL PLAZA", "otra.city/event"], "color": "#ff5fb4" } } ],
  "bays": [...], "crossings": [...], "signs": [...], "bollards": [...], "reserved": []
}
```

### `public/city/lots.json` (generated)

`{ spawn, centre, roads: { id: { id, name, lots: [ids] } }, lots: { id: { id, road, n, address, x, z, yaw } } }`

### `public/plots/lots.json` (registry, written by the manifest builder)

`{ lots: { "city-hall": "boulevard-8", ... }, placed: { "boulevard-8": { x, z, yaw }, ... } }`

`placed` freezes where each held lot stood when it was assigned. The plat is
regenerated from the map, so a map edit that moved a claimed lot would
regenerate a plat that agrees with itself; `build-map --check`, the manifest
builder and `map-check` all compare the plat against `placed`, never against
the plat on disk (the critic's first finding). A freed lot's record is
dropped, so it may move again.

### `public/plots/index.json` (generated)

`{ version, spawn, roads: [{ id, name, lots }], lots: [ { ...plot.json, lot, address, road, n, x, z, yaw, glb, base, poster } ], vacant: [ { lot, address, road, n, x, z, yaw, claim } ] }`

`plot.json` gains one optional field: `lot` (a lot id). The manifest's `lot`
is the registry's word; a `lot` in plot.json that disagrees is ignored.

## 4. Runtime flow

1. `index.html` → `loadStreet` (fetches the manifest, builds lot furniture)
   → `loadWorld` (map + plat + venues → fence, presets) → `buildRoads`.
2. Plots load into a container at `(x, 0, z)` rotated `yaw`; lights become
   pool sources with the lot centre; doors at `(0, 0, 4.62)` in lot space.
3. Spawn: `/s/<slug>` and `/lot/<id>` use `standingPoint(lot)` — 6.7 m in
   front of the centre (the pavement), facing the lot; `/` uses `map.spawn`.
4. A click on a board: a per-lot board carries `userData.link`; the merged
   vacant board carries `userData.linkAt(faceIndex)`; both feed the existing
   two-step pill.

## 5. Interfaces

```js
// public/js/city-map.mjs (node + browser)
roadSegments(map) → [{ road, index, id, from, to, a, b, L, ux, uz, lx, lz, t0, width, pavement, half, trimA, trimB, endA, endB, lotsFrom }]
platLots(map, venues, trace?) → { roads: { id: { id, name, lots, byRequest? } }, lots: { id: lot } }
rankFree(plat, takenIds, centre) → [lot]            // default allocation order (set-aside roads last)
fenceShapes(map, plat, venues) → shapes; fenceContains(shapes, x, z); fenceReach(shapes); shapeBounds(s)
fenceInfill(shapes, radius, cell) → { kind: 'mask', ... }   // the closing, as a shape
lotToWorld(lot, lx, lz); lotFront(lot, d); standingPoint(lot, d = 6.7) → { x, z, yaw }
roadLamps(map); roundaboutArcs(map, r); roundaboutLamps(map, r); allLamps(map); namePlates(map); deadEnds(map)
islandChevrons(map, r) → [{ roundabout, road, at, face }]   // a board facing each arm; roundaboutLamps adds an island column (no totem)
islands(map) → [{ id, x, z, r }]   // every island as a circle: js/player.js walks you round it, not into it
LOT_SIZE, LOT_HALF, LOT_PITCH, LOT_YARD, FENCE_FILL, BOARD_LOCAL, BLADE

// public/js/world.js
loadWorld({ base }) → { map, plat, lots, venues, shapes, presets, reach, spawn, contains, lotById, toWorld, venueForPath, ... }
// public/js/roads.js
buildRoads(scene, world) → { group, colliders, interactables, sources }
// public/js/street.js
loadStreet(scene) → { manifest, group, colliders, interactables, sources, update(dt) }
```

## 6. Error isolation

- A registry that names a lot the plat lacks: the manifest builder throws
  (CI red), never silently re-places a plot.
- A `plot.lot` that is unknown or held: assigned the default, logged, reported
  by the status endpoint. The dry run already said so.
- A missing `lots.json`/`map.json` in the browser: `world.js` falls back to an
  empty map (no roads, a small fence around the spawn) and logs; plots still
  load from the manifest, which carries its own geometry.
- A board atlas larger than the GPU allows: chunked at 64 boards per texture
  (4096 × 2560), and blade faces at 64 per texture (2560 × 1664), so the
  count is unbounded.

## 7. Performance budgets

- Road furniture is instanced: dashes, lamp posts, lamp heads, bollards,
  crossing stripes, plate posts, plate bodies — one draw call per kind.
- Lots: a vacant lot's pad, strips, corner posts and marker, and every
  board's post, cube and backing, instanced (a claimed board's cube takes its
  plot's colour from the instance); board faces merged per 64-board atlas,
  one set for plots and one for vacant lots. About a dozen draw calls for any
  number of lots. A claimed lot's blade sign adds no kind (its pole, bracket,
  panel and finial are board kinds) and one face atlas per 64 claimed lots.
  Claimed boards used to be four draws each, which made every
  listing four more draw calls in the stadium's match view down the avenue —
  enough to take it over MATCH_CALLS (scripts/venue-check.mjs) in December 2026.
- Light sources ~60 (lamps) + plot lights; the pool stays 8 lit.
- Walkthrough poses keep their per-lot slope; the base is re-measured once.

## 8. Assumptions (challengeable)

- Roads are straight between nodes; curves are chains of short segments.
- Lots on both sides of a road need the road to be ≥ 13 m from anything
  else; the plat drops what does not fit rather than squeezing it.
- A road's chain origin never moves; growth is at the far end or by new roads.
  `lib/city-growth.mjs` is the only code that edits the map, and it proves
  each addition by re-platting: every lot the map affords keeps its place
  (`docs/directory.md`, "how the map grows").
- The city centre for allocation is `map.centre` (City Hall's x=0).
