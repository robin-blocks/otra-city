# Walk test 2: the same walks by pointing, with the map (2026-12-15)

**Question:** does pointing at the ground to walk, together with the map,
fix what went wrong in [walk test 1](walk-test-1.md)? In walk test 1 the
model steered by holding keys and had no map.

**Result:** yes. The model reached both doors:
- **PasteGuard:** it stopped in the doorway. In walk test 1 it stopped 6 m
  short.
- **Square Promo Card Maker:** it arrived. In walk test 1 it got lost and
  gave up.

The map did the wayfinding. Clicking a door from close up put the avatar in
the doorway both times. The new problem was the camera: after a drag it
kept turning for seconds, so clicks landed on a different view from the one
in the model's last screenshot.

## What changed since walk test 1

- **Click-to-walk** (this branch): click a spot on the ground and the avatar
  walks there by itself. A cyan ring marks the spot. Spots further than 20 m
  are refused with a pink ring. Clicking a wall walks you to just in front
  of it. Shift-click runs.
- **The map was allowed**, to look at only: opening it, reading names and
  finding "you are here". Its "Walk in" button teleports, so it was not
  allowed.
- **Keys were not allowed.** Dragging to turn the camera and scrolling to
  zoom were.
- **Everything else was as before:**
  - a fresh Claude Code session (Opus) that read nothing in the repository;
  - the same start (outside City Hall, alone) and the same two targets;
  - a limit of 40 moves per walk, where a move is a walk click or a drag;
  - one position read at the end.
- **The brief and the session's full report:** the session "Walk otra.city by
  pointing (walk test 2)". Its move log is in
  [walk-test-2/move-log.md](walk-test-2/move-log.md).

## Results

| | Walk 1: PasteGuard | Walk 2: Square Promo Card Maker |
|---|---|---|
| Outcome | ARRIVED, **in the doorway** | ARRIVED, **at the door** |
| Moves | 10: 7 walk clicks, 3 drags | 11: all walk clicks (10 of them running), no drags |
| Also | 2 scrolls, 2 map opens, about 28 screenshots and 4 zooms | 2 scrolls, 3 map opens, about 20 screenshots and 7 zooms |
| Time | about 5.5 min | about 4 min 50 s |
| End position | x 35.58, z 7.65 | x 53.46, z 27.17 |
| From the door's standing point | 0.4 m sideways, 2.9 m nearer the shop | 0.8 m sideways, 1.7 m nearer the shop |
| Walk test 1, same walk | ARRIVED, but 6.2 m sideways, by the info board; 11 moves, 1 min 44 s | GAVE UP, lost about 100 m away; 39 moves, 5 min 50 s |

The standing point is where the city puts a visitor outside a shop: on the
pavement, facing the door. I checked both end positions by standing an
avatar there. Walk 1 ended inside PasteGuard's lit entrance. Walk 2 ended at
Square Promo Card Maker's frontage, beside its info board.

**Time:** walk 1 took longer than in walk test 1. Drags went wrong, and the
model waited and took extra screenshots to see whether the camera had
stopped. Each move still cost about 10 s of Claude Code overhead.

## What happened

**Walk 1:**
- The map showed PasteGuard three lots along on the same side as City Hall.
- The model dragged to look along the street and turned the wrong way, as in
  walk test 1.
- Its next two clicks walked it somewhere else: across the road, then back to
  City Hall. The camera was still turning from the drags.
- After that it stopped dragging and clicked the pavement at the edge of the
  screen. That moved it 6 to 8 m a click.
- From 12 m away it clicked what it took for PasteGuard's door. It stopped
  5 m short, by the info board: the same mistake as walk test 1.
- One click on the lit doorway from close up put it in the doorway.

**Walk 2:**
- The map showed Square Promo Card Maker on the next street round the
  corner, and which side of the street it was on.
- The model ran along the boulevard in 6 m clicks, used the map once more to
  check where it was, and turned into the side street.
- There the shopfronts were dark and seen side-on, so it ran 5 to 8 m past
  the shop before it could read the name.
- One click on the door brought it back. The camera was pressed into the
  wall, so it opened the map to check it had arrived.

## What it tells us

- **Pointing fixes steering.** No walking into posts, no drifting, no lining
  up with a door one step at a time. A click on a door from close up lands in
  the doorway.
- **The map fixes wayfinding.** It gave the street, the side and the corner,
  and it was the only way to confirm arriving when the view was blocked.
- **A view must stay still between looking and pointing.** The camera's
  easing after a drag is counted in frames, at 5% of the remaining turn per
  frame. At 60 fps it settles in about a second. At the couple of frames a
  second the test pane ran at, it was still turning tens of seconds later.
  - A slow model clicks on the screen it saw, not the one now showing, so a
    point has to be read against the picture it was chosen from.
  - The client fixes merged in #234 step the camera more often when frames
    are slow. That shortened the drift to about 6 s but didn't remove it.
  - **Fixed 2026-12-16:** the easing now counts seconds, not frames. One
    second after a turn it is 96% done at 10 fps, the same as at 60. At 2 fps
    it is 80% done, against 43% before. Below 4 fps the frame loop still runs
    time at half speed, because it caps each frame at 0.25 s.
- **You can see about 8 m ahead.** The camera faces the shopfronts, so the
  view along the pavement is short and the 20 m reach went unused. It took
  6 to 8 m clicks to cover 36 m.
  - **Changed 2026-12-16:** while the body walks by itself, the camera now
    eases round to look along the way.
- **Signs are still the weak point.** Names on the side street were dark and
  side-on until the model was level with them, the same problem as walk
  test 1.

## What the model asked for

- A camera that stops as soon as a drag ends, or a way to turn by clicking.
  (The easing counts seconds since 2026-12-16.)
- Clicking on the map to set a walking target (walked on foot, not a
  teleport). (Built 2026-12-16 as "Walk there" on a building's card.)
- A camera that looks where you're walking. (Built 2026-12-16.)
- Shop names readable at an angle from the street. (Blade signs, #236.)
- A notice that you're at a shop's door. (Not built.)

## Rerunning

- **For a fair comparison, change one thing at a time.** That is no longer
  possible: since this test the camera's easing counts seconds, every
  claimed lot has a blade sign, the camera looks along the way while you
  walk, and "Walk there" on the map walks the whole way (all 2026-12-16). A
  rerun tests them together, so keep its record of which it used: map walks
  or clicks.
- **Keep:** the same start, targets, move limit and blind session.
