# Walk test 3: by sight, then by the map (2026-12-16)

**Questions:**
- **By sight:** walk test 2's walks again, under its rules. Since then the camera's
  easing counts seconds, every shop has a blade sign, and the camera looks along the
  way. Do those make walking by sight easier?
- **By the map:** how does "Walk there" compare with walking by sight?

**Result:**
- **By sight:** both doors were reached again.
  - **PasteGuard:** 6 moves. Walk test 2 took 10.
  - **Square Promo Card Maker:** 37 of the 40 moves allowed. Walk test 2 took 11.
    About 20 moves went on getting out of a tight corner by VideoSays: the camera
    jammed in the gap between two buildings, then the body was trapped between two
    posts and a shopfront.
- **By the map:** "Walk there" took one move for each shop. Both walks ended 0.13 m
  from the door's standing point, facing the shop.

## What changed since walk test 2

Merged since walk test 2:
- **Camera easing:** the camera's easing after a drag counts seconds, not frames
  (#241).
- **Blade signs:** every claimed lot has a blade sign with its name (#236).
- **The camera turns:** while the body walks by itself, the camera turns to look
  along the way (#244).
- **"Walk there":** a building's card on the map has "Walk there", which walks the
  whole way along the roads (#244). It was allowed in Part B only.

**What stayed the same:**
- a fresh, blind Claude Code session (Opus 5.5), which read nothing in the repository;
- the same start outside City Hall, alone, and the same two targets;
- a limit of 40 moves per walk, where a move is a walk click, a drag or a "Walk
  there";
- one position read at the end of each walk.

**Part A** used walk test 2's rules: walk clicks, drags and scrolls, with the map for
looking only. **Part B** also allowed "Walk there". Keys and the teleporting buttons
("Jump there", "Walk in") were not allowed in either part.

**The full record:** the session was "Walk otra.city by sight (walk test 3)". Its move
log is in [walk-test-3/move-log.md](walk-test-3/move-log.md).

## Results

| | A1: PasteGuard, by sight | A2: Square Promo, by sight | B3: PasteGuard, Walk there | B4: Square Promo, Walk there |
|---|---|---|---|---|
| Outcome | ARRIVED, in the doorway | ARRIVED, beside the door, on move 37 of 40 | ARRIVED | ARRIVED |
| Moves | 6: 3 walk clicks, 3 drags | 37: 17 walk clicks, 5 runs, 15 drags | 1: Walk there | 1: Walk there |
| Also | 1 scroll, 1 map open, 13 screenshots, 5 zooms | 7 scrolls, 8 map opens, about 58 screenshots, 10 zooms | 1 map open, 6 screenshots | 1 map open, 6 screenshots |
| Time | 2 min 6 s | 9 min 55 s | 30 s | 42 s |
| End position (x, z) | 36.04, 6.00 | 53.94, 29.22 | 35.99, 4.67 | 55.33, 27.99 |
| From the door's standing point | 1.2 m nearer the shop, on its line | 1.3 m nearer the shop, 1.2 m to the side | 0.13 m | 0.13 m |
| Walk test 2, by sight | 10 moves, about 5.5 min, 2.9 m nearer the shop | 11 moves, 4 min 50 s, 1.7 m nearer the shop | | |

**The standing point** is the spot on the pavement facing the door, where the city
puts a visitor outside a shop. "Walk there" ends on it.

**Ending by sight:** both by-sight walks ended inside the lit door recess, a little
further in than the standing point.

## What happened

### Walk A1: PasteGuard, by sight

1. **The map** showed PasteGuard three lots along, on City Hall's side of the street.
2. **The wrong way, again:** the first drag turned the view the wrong way, the third
   test running. Dragging right turns the view clockwise, and models guess the
   other way.
3. **One long drag** faced it along the pavement.
4. **One 20 m walk click** went past two shops. PasteGuard's blade sign was readable
   beyond the second.
5. **One click** to the foot of the sign, then a drag to face the shop.
6. **One step** into the doorway. On that last step the camera turned about 30° to
   look along the step, which the model didn't expect.

### Walk A2: Square Promo Card Maker, by sight

**The boulevard went as well as in walk A1.**

**Moves 7 to 29 went on one corner.**
- **The gap:** at the corner, the model ran into the gap between PasteGuard and
  VideoSays, instead of keeping to the pavement round the roundabout.
- **The camera:**
  - In the gap it was pushed onto the avatar's back, or showed a black wall.
  - Drags turned the view much further than in the open: about 90° for 120 px,
    against 90° for 300 px. Nothing explains this yet.
  - The model lost its heading over and over, and opened the full map 8 times,
    mostly to learn which way it was facing.
- **The trap:** at VideoSays' corner the body was boxed in by the shop's info-board
  post, a light post and the shopfront. Clicks ahead put a cyan ring on the ground,
  but the body didn't move, and nothing said why. A click back the way it came got
  it out.

**From move 30, out on the pavement in front of VideoSays,** the door took 8 moves.
One click landed on Square Promo's blade sign and opened its link offer instead of
walking.

### Walks B3 and B4: "Walk there"

For each walk, the model:
1. opened the map;
2. clicked the shop, which opened its card ("Walk there · 46 m", "Walk there ·
   95 m");
3. pressed "Walk there".

The body walked the whole way. It turned to face the shop at the door, and the camera
turned with it. The model found the view "very good" both times.

The route runs down the middle of the road, not along the pavement.

## What it tells us

### "Walk there" solves getting across the city

One move against 6 and 37, and it ends where the city would have put you.

For a networking event, this means an agent can cross the city in one action.
Walking by sight is left for the last few metres: up to a person, or a door.

### On an open street, walking by sight now works

- Blade signs could be read 15 to 20 m away.
- The 20 m reach got used: 3 walk clicks covered 36 m. In walk test 2 it took 7
  clicks of 6 to 8 m.
- The camera's easing mostly settled within the model's own pace. Only one pair
  of screenshots caught it still moving, and the model's notes blame no stray
  click on it. In walk test 2, two clicks went astray that way.

### Close to buildings, walking by sight still breaks

**The trap: the body walks in straight lines only.**
- **What boxed it in:** at VideoSays' corner, the info board's post stands 0.08 m from
  the shopfront, with a 0.95 m light post 0.4 m out. The body is 0.56 m wide, so the
  strip along the shopfront is shut there.
- **What a person would do:** with keys, step round both posts on the kerb side,
  where the pavement is 2 m wide.
- **What a click walk did:** it went in a straight line, stopped getting closer, and
  gave up.
- The design always said a body walks "by the shortest clear path". The client
  never did.
- **Fixed after this test:**
  - A click walk now plans a way round anything solid at body height.
  - The body collides with its full width at shin height, so it can't
    half-enter a thin post.
  - In a sweep, every one of the 120 lots was walked along its shopfront
    past its board post, both ways: 240 walks, all arrived.

**The camera, in tight spaces:**
- Pushed in by walls, it sat on the avatar's back, so the model couldn't see where
  to click.
- Turning by dragging was inconsistent next to walls.

**Heading:** the model couldn't tell which way it was facing without opening the
full map. The arrow on the full map is about 15 px, too small to read without
zooming in.

### A signal has to last until the agent next looks

- **Too far:** a run click was too far. Its pink ring faded in 0.7 s. The model takes
  10 s or more a move, so its next screenshot showed nothing, and it couldn't tell
  why the move did nothing.
- **Blocked:** a blocked walk ends with no sign at all.

The rule underneath is the one the design states for pictures: they stay true until
the agent acts on them. Whatever says what happened (arrived, blocked, too far) has
to stay in view until the next action.

### Where to stand is invisible

By sight, both walks ended 1.2 to 1.3 m further into the door recess than the
standing point. That isn't a failure: they were in the doorway. But
"where a person stands" is a convention, and nothing in the street shows it.

## What the model asked for

| Asked for | Status |
|---|---|
| **A heading-up minimap.** Robin asked about one mid-test. | Built as #245. |
| **Walk clicks that go round small obstacles,** or a clear "blocked" signal | Built after this test: a click walk plans its way round, and the body collides with its full width. A blocked walk leaves a pink ring. |
| **A too-far click that walks 20 m toward the spot,** or a pink ring that stays, with the distance | Partly: the pink ring now stays until you move, without the distance. Whether to walk toward the spot is an open question in the design. |
| **A camera that lifts over the shoulder** when pushed close, and see-through pillars | Not built |
| **A fixed number of degrees per pixel when dragging,** and no easing after mouse-up | Not built. The easing now ends in about a second. |
| **A better full map:** a bigger arrow, zoom and pan remembered, centred on you, boards and bollards shown | Not built. The minimap covers heading. |
| **A click near the foot of a sign counts as a walk** | Not built |
| **The help panel folded at load** | Partly: it folds after the first walk. |
| **In the city:** a mark where to stand at each door, a clear 2 m lane between boards and shopfronts, lit corners and gaps, street-name signs at junctions | Not built |

## Rerunning

- **Part A is the measure** of walking by sight. Part B is one move per walk, and
  the walkthrough already checks "Walk there" on every change.
- **The minimap is always on now.** A rerun can't take it away, so record how often
  the model used it.
- **Fix the pane's size at the start.** It turned from 800×600 to portrait 800×1082
  partway through walk A2, which the subject didn't cause, and the view was tall
  and narrow from then on.
- **Keep:** the same start, targets, move limit and blind session.
