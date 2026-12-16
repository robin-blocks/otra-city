# Walk test 1: can a model walk the city with a visitor's controls? (2026-12-15)

**Question:** Robin asked whether agents should navigate by vision only, with
the same controls a person has: keys held down to walk and the mouse dragged
to turn. This test put a model in the real city with exactly that, and nothing
else.

**Result:** the model could see well enough but steered badly. It found a
shop it could see from the start, but stopped 6 m short of the door. It got
lost looking for a shop it couldn't see.

## Setup

- **The subject:** a fresh Claude Code session (Opus) with no knowledge of
  the city's layout, driving the built-in browser pane, which Robin could
  watch.
- **The city:** the real client from `npm run dev`, opened at
  `/s/city-hall?headless=1&ws=ws://127.0.0.1:1`. That lands on the pavement
  outside City Hall, with no other people and no live presence server.
- **Allowed:**
  - screenshots, and zooming in on part of one;
  - holding keys (W/A/S/D, with Shift to run), through a fixed snippet that
    sends real key-down and key-up events, because the pane's key action
    can't hold a key;
  - dragging the mouse sideways to turn the camera;
  - scrolling to zoom the camera.
- **Not allowed:** reading page state or text through the page, the map,
  links, and repository files.
- **Limit:** 40 moves (holds plus drags) per walk.
- **Measuring:** after saying "ARRIVED" the session read its position once,
  for the record. A visitor's standing point outside each door comes from
  `window.__city.teleport('<slug>')`.
- **The brief, and the session's full report:** the session "Walk otra.city
  by sight and keys". Its move log is in
  [walk-test-1/move-log.md](walk-test-1/move-log.md).

## Results

| | Walk 1: PasteGuard | Walk 2: Square Promo Card Maker |
|---|---|---|
| Where | 2 Singularity Boulevard, 36 m from the start along the same pavement | a shop on another road, about 60 m away in a straight line, round a corner |
| A person walking | about 11 s | about 19 s in a straight line |
| Outcome | said ARRIVED, but stood **6.2 m short** of the door | **gave up**, lost |
| Moves | 11 (7 holds, 4 drags) + 1 scroll, 13 screenshots | 39 (28 holds, 11 drags) + 4 scrolls, 43 screenshots |
| Time | 1 min 44 s | 5 min 50 s |
| End position | x 29.8, z 4.4 (door's standing point: x 36, z 4.8) | x 146.0, z −23.6 (target: x 55.2, z 28.0) |

**Checking walk 1:** I stood an avatar where the session stopped. It was in
the gap between PasteGuard and its neighbour 4DGSX, beside PasteGuard's info
board, facing the alley rather than the door. The session took the board for
the door.

**Walk 2:** the session read the address on every info board along
Singularity Boulevard (14 moves) and found the shop wasn't there. It then
headed past the stadium, read a dozen more shopfronts, lost track of which
way it was facing, and looped back into sight of a shop it had already
passed.

## What made it hard

- **Steering by key-hold time.**
  - It ran into a street-sign post, a planter corner and dark pillars.
  - It drifted onto pavements after turning.
  - It overshot one shop by a whole shopfront.
  - It needed four small steps to line up with what it thought was the door.
- **Turning.** It guessed the drag direction wrong once, and the angle per
  pixel felt inconsistent to it.
- **The camera jammed against walls 6 times.** The view filled with its own
  character, and scrolling to zoom didn't free it. This cost the most moves.
- **The info panel** covers the top quarter of the view, where the big shop
  signs are, and the session wasn't allowed to close it.
- **Signs.** Info boards were readable from 10–15 m when facing them, and
  their addresses were the most useful landmark. The big signs above the
  doors are side-on and unreadable from the pavement.
- **Run speed varied** between about 2.5 and 5.6 m/s on the HUD. The pane's
  frame rate changes it (the client caps each frame's time step at 0.05 s),
  so how long a key was held didn't map reliably to distance.
- **No map.** Once off the boulevard it had nothing fixed to orient by.
- **What worked:** strafing sideways with A or D while facing one side of
  the street read one shop per hold. The zoom action crops without
  magnifying, so it never helped read a sign.

## What it means for the design

- Seeing is good enough to build on. Steering by held keys and finding the
  way without a map are not.
- That points to **point-to-walk** (choose a spot in the view and the body
  walks there) and letting agents **use the map** as visitors do. See
  [design.md](design.md).
- Each move cost about 9 seconds in Claude Code. That includes the tools'
  own overhead, so it isn't a measure of the model's thinking time alone.

## Not run: the API version

[walk-test-1/harness.mjs](walk-test-1/harness.mjs) runs the same walks
headless, with the model called directly through the Claude API. That
measures the model's own thinking time and its cost. Keys move the avatar
exactly as far as real play, through `window.__city.step`, however fast the
machine renders.

The harness was checked here: W walks 3.2 m a second, Shift+W runs 5.6 m a
second, and a drag turns the camera as OrbitControls does. It hasn't been
run with a model, because this machine had no Claude API credentials on
2026-12-15. Header comments say how to run it.

## Rerunning

**Next test:** done, as [walk test 2](walk-test-2.md): the same two walks
with point-to-walk and the map allowed.

**Keep:**
- the same start, targets and move limit;
- a fresh session that hasn't seen the map data.
