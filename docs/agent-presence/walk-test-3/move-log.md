# Walk test 3: log (subject session)

Date: 2026-12-16. Model: Claude Opus 5.5, in the Claude desktop app's built-in browser pane.
Server: `preview_start` with `name: "viewer"` on port 5173, started about 10:15:30.
Start URL for every walk: `http://localhost:5173/s/city-hall?headless=1&ws=ws://127.0.0.1:1`, freshly loaded each time.

## Results

| Walk | Target | Outcome | Moves (walk / run / drag / Walk there) | Time | End position (x, z) |
|---|---|---|---|---|---|
| A1 | PasteGuard | ARRIVED | **6** (3 / 0 / 3 / 0) | 10:15:55 to 10:18:01 (2 min 06 s) | 36.04, 6.00 |
| A2 | Square Promo Card Maker | ARRIVED (37 of 40 moves used) | **37** (17 / 5 / 15 / 0) | 10:18:15 to 10:28:10 (9 min 55 s) | 53.94, 29.22 |
| B3 | PasteGuard | ARRIVED | **1** (0 / 0 / 0 / 1) | 10:28:45 to 10:29:15 (30 s) | 35.99, 4.67 |
| B4 | Square Promo Card Maker | ARRIVED | **1** (0 / 0 / 0 / 1) | 10:29:25 to 10:30:07 (42 s) | 55.33, 27.99 |

Other counts:

| Walk | Scrolls | Map opens | Screenshots | Zooms |
|---|---|---|---|---|
| A1 | 1 (5 ticks, no effect) | 1 | 13 | 5 |
| A2 | 7 (4 in the 3D view, 3 on the map) | 8 (plus 1 map pan) | about 58 | 10 |
| B3 | 0 | 1 | 6 | 0 |
| B4 | 0 | 1 | 6 | 0 |

**How close I stood by sight.** "Walk there" gives a reference spot at each door. My Part A end points compare to it like this:
- **PasteGuard:** the same x (36.04 against 35.99), and 1.3 m further into the door recess (z 6.00 against 4.67).
- **Square Promo:** 1.4 m further in (x 53.94 against 55.33) and 1.2 m off-centre to the south (z 29.22 against 27.99). I was beside the door's cyan-lit jamb, which I had taken for the north jamb; it is the south one.

## Blindness and setup notes

- I read no repository file and no git history. I did not read the sibling notes in the shared notes folder, because they could describe the layout.
- I never called `read_page`, `get_page_text` or `find`. The only JavaScript I ran was the one position read after each walk.
- **Not asked for, but seen:** the browser tools print some page text on their own.
  - `preview_start` and `navigate` printed the home page's and City Hall's accessibility lines: help text, map category names, and the tab title "OTRA CITY HALL — 8 Singularity Boulevard".
  - Clicks printed "Changed in the page" diffs. These included the card text in Part B (for example "Walk there · 46 m", "· 4 Claude Code Circus") and the sign pill in walk A2.
  - None of this gave away a route. I'm recording it for completeness.
- **The pane changed shape on its own.** It started at 800×600 and turned portrait, 800×1082, while the map was open for the first time. I didn't cause this. From then on the 3D view was tall and narrow.
- **The help panel** covered roughly the top quarter of the view at load. It folded itself to one line after the first walk click.
- **Drag calibration** (learned in walk A1): in open space, a 300 px horizontal drag turned the view about 90°. Dragging right turned the view clockwise (facing south became facing west). Dragging down tilted the camera toward top-down.

## Walk A1: PasteGuard (Part A, map for looking only)

Start 10:15:55. End 10:18:01. **ARRIVED.** Position x=36.04, z=6.00.

Map first (it doesn't count as a move). PasteGuard is the third lot east of City Hall on the same (south) side of Singularity Boulevard. Its white frontage edge is on the north side, so its door faces the boulevard. The view at load looks south at City Hall, so east is on the left of the screen.

| # | Kind | Meant to | What happened |
|---|---|---|---|
| 1 | drag →300 | turn to look east along the pavement | ⚠ Turned 90° the **wrong way**: the view looked west, and the Fernseed sign appeared on the left with Glow Garden ahead. I had guessed the drag direction wrong. |
| 2 | drag ←600 | turn 180° to face east | Worked: City Hall, then Fernseed and 4DGSX signs on the right, the road on the left. ⚠ The camera **kept easing after the drag ended**: two screenshots with no input in between differed. |
| 3 | walk click | walk about 20 m east along the pavement | Walked at 3.2 m/s past City Hall and Fernseed. The "PasteGuard" blade sign was readable beyond 4DGSX. |
| 4 | walk click | walk to the base of the PasteGuard sign | Stopped at PasteGuard's frontage, near the corner. Fascia, blade sign and info board all readable. |
| 5 | drag →300 | turn to face the shop (south) | Worked exactly. The avatar was already in front of the central lit opening. |
| 6 | walk click | step to the centre of the door | Took a small step east into the recessed doorway. ⚠ The camera swung about 30° to look along the step, which I didn't expect. Declared ARRIVED. |

- Scrolls: one scroll-down of 5 ticks (to zoom out), before move 1. It had no visible effect; the camera was probably already at maximum distance.
- **My view while walking:** it helped. The boulevard is open, the camera sat behind and above the avatar, and blade signs could be read 15 to 20 m ahead. The street is lit and each shop is distinct.

## Walk A2: Square Promo Card Maker (Part A)

Start 10:18:15. End 10:28:10. **ARRIVED** on move 37 of 40. Position x=53.94, z=29.22.

**The map.** I panned it once. The boulevard ends at a roundabout. South of it runs a north–south road, which 3D info boards later named Claude Code Circus. On that road's west side are VideoSays, then Square Promo, both facing east onto the road. The plan was: east to the corner, turn south, pass VideoSays, reach Square Promo's door. It's about 20 m beyond the corner.

| # | Kind | Meant to | What happened |
|---|---|---|---|
| 1 | drag ←300 | face east (from the walk A1 calibration) | Worked. |
| 2 | run | run about 20 m along the pavement | ⚠ **Nothing happened.** No ring was visible in the next screenshot. Probably too far, with a pink ring that had already faded. The move was lost. |
| 3 | run | run a little less far | Ran at 5.6 m/s to 4DGSX. |
| 4 | run | run to the corner past PasteGuard | A cyan ring showed. ⚠ The avatar **stopped at PasteGuard's frontage**, short of the corner. |
| 5 | drag →300 | face south | I was facing PasteGuard's door again (I'd overshot what I meant). |
| 6 | drag ←180 | face south-east toward the corner | I could see the corner and a "STADIUM →" sign. |
| 7 | run | run onto the corner pavement | ⚠ Ended in the **narrow gap between PasteGuard and VideoSays**. The camera was pushed against PasteGuard's pillar, the avatar was half hidden, and it was very dark. |
| — | scrolls | zoom out (down 5), then zoom in (up 3) | Zooming out did nothing. Zooming in moved the camera slightly. |
| — | map | check position | The green arrow sat at VideoSays' north-west corner, just south of the boulevard. |
| 8 | drag ←120 | turn a little toward the road | ⚠ The view swung **about 90° or more** to the Stadium West Gate, far more than 120 px gives in the open. |
| 9 | drag →200 | turn back toward the south | ⚠ The camera **jammed onto the avatar's back** in front of a dark wall. |
| — | scroll up 10 | try for first person | ⚠ The camera jumped to look at the STADIUM sign's front with the avatar behind it. It never went first person. |
| 10 | walk click | step out into the open | Barely moved. It faced a black wall, VideoSays' north side. |
| 11 | walk click | walk east along that wall | Moved a few metres east. The cyan ring was under the avatar's feet; the stadium and a tree planter came into view. |
| 12 | drag →300 | face south | Showed only a black wall. |
| 13 | drag ←300 | face east again | Back to the stadium view. |
| 14 | walk click | walk to the kerb by the roundabout | Worked. Stadium West Gate ahead. |
| 15 | drag →300 | face south | Saw the "视频说 Videosays" blade sign and VideoSays' corner pillars, at a confusing angle. |
| 16 | drag ←150 | look along the pavement | Saw a zebra crossing on the left and Claude Terrace shops in the distance (Autocat, Harbour Desk, AgentCostGuard). The camera was roughly looking south. |
| 17 | walk click | walk south along the pavement | ⚠ **Moved about 1 m**, then stopped: blocked. |
| — | map | check position | At VideoSays' north-east corner, on its frontage line. The arrow was too small to read its direction. |
| 18 | drag ↓200 | tilt for a view from above | Fully top-down, but very dark. |
| 19 | drag ↑100 | tilt back to about 45° | Showed the zebra crossing, two pillar slabs and the info board. |
| 20 | walk click | walk onto the lit pavement under the VideoSays sign | Small move. The avatar ended between two dark slabs. |
| 21 | walk click | walk onto the crossing, into open space | ⚠ The camera **jammed on the avatar's back**; the avatar filled the screen. |
| 22 | drag →300 | turn | Showed VideoSays' info board ("3 Claude Code Circus") from the front, with the avatar trapped behind it. |
| 23 | walk click | walk out to the left | Still jammed. |
| 24 | walk click | walk out to the right | No move. |
| — | map (zoomed) | check heading | Arrow tip points south, still at VideoSays' north-east corner. *(Robin asked about a GTA-style minimap here; answered in chat. See below.)* |
| 25 | drag ↓250 | look from above | Top-down. The info board and blade sign could be seen from above, next to the avatar. |
| 26 | walk click | walk south past the board | ⚠ Nothing happened. Looking again, I had clicked beyond the shopfront line, inside the building. |
| 27 | walk click | walk south, on the pavement this time | ⚠ Nothing happened; the next frame was identical. |
| 28 | walk click | walk a short way south | A cyan ring appeared about 3 m ahead, but **the avatar didn't move**. It was trapped in a pocket: the info board to the east, a bollard light to the south, the shopfront pillar to the west. |
| 29 | walk click | back out north-east | **Free**, out of the pocket. |
| 30 | walk click | walk past the info board on its road side | Worked. |
| 31 | run | run south along VideoSays' front | Worked. The VIDEOSAYS fascia lettering could be seen from above. |
| 32 | walk click | walk past the lamp post | Worked. Next to Square Promo's info board, which read "…Promo Card Maker" at an angle. |
| 33 | drag ↑170 | tilt back toward eye level | An angled view looking south: the "Square Promo Card Maker" blade sign was clear. |
| 34 | walk click | walk past the info board | ⚠ **The click hit the blade sign.** It opened the pill "Square Promo Card Maker — printfold-size-check… click here to open in a new tab". No walk. (I didn't click the pill.) |
| 35 | drag →300 | face the shopfront (west) | Info board "4 Claude Code Circus", a screen showing "Make a square promo card", and the "…MAKER" fascia. |
| 36 | walk click | walk to the opening under the fascia | Walked south. The camera turned to look along the frontage, showing the door recess under "SQUARE PROMO CARD MAKER". |
| 37 | walk click | step in front of the door | Ended beside the door's cyan-lit jamb. Declared ARRIVED. |

**My view while walking: it mostly hindered me.**
- On the boulevard it was as good as in walk A1.
- From the corner onwards (moves 7 to 29), the camera was in tight spaces: the gap between PasteGuard and VideoSays, and VideoSays' corner. The camera collided with pillars and walls and pushed in onto the avatar's back. The avatar often filled half the screen, or the screen was a black wall.
- Gaps between buildings are very dark.
- Drags near walls turned much further than in the open, so I lost my heading over and over. I opened the map 8 times, mostly to find out which way I was facing.
- Tilting to top-down (moves 18, 25) showed the layout best, but it's dark and hard to read.
- Once out on VideoSays' front pavement (moves 30 to 37), the view was useful again.

## Walk B3: PasteGuard (Part B, "Walk there" allowed)

Start 10:28:45. End 10:29:15. **ARRIVED.** Position x=35.99, z=4.67.

- **Map, then the card** (map use, not a move). Clicking PasteGuard opened a card. It had a photo of the shopfront with the door in the centre, "Walk there · 46 m", "Jump there", the site link and "listing page".
- **Move 1, Walk there.** The map closed and the avatar walked at 3.2 m/s. The route:
  - First it stepped north into the road. The first frame looked at PromptFrenzy across the boulevard.
  - Then it went east along the road's centre line, with a cyan ring visible on the pavement by PasteGuard's info board.
  - It stopped centred at PasteGuard's door, and the camera turned to face the shop.
- About 15 s of walking.
- **My view while walking: very good.** The camera looked ahead along the route and turned to face the door on arrival.

## Walk B4: Square Promo Card Maker (Part B)

Start 10:29:25. End 10:30:07. **ARRIVED.** Position x=55.33, z=27.99.

- **Map, then the card.**
  - The photo shows the door under the "SQUARE PROMO CARD MAKER" fascia, with a cyan light strip beside it. The card's photo would have answered my door question in walk A2 had I opened it.
  - The card offers "Walk there · 95 m", against about 55 m in a straight line. It gives the address "4 Claude Code Circus".
- **Move 1, Walk there.** The route:
  - It stepped north into the boulevard again (the camera faced PromptFrenzy).
  - It went east down the centre line past PasteGuard and round the roundabout, with the tower on the left and the stadium wall ahead.
  - It went south down Claude Code Circus.
  - It stopped on a cyan ring centred at Square Promo's door, and the camera turned to face the shop.
- About 35 s of walking.
- **My view while walking: very good.** I didn't have to do anything. Note that the route walks in the middle of the road, not on the pavement.

## What helped

- **The map.**
  - Shop names on every lot.
  - The white frontage edge on each lot shows which way its door faces. That told me PasteGuard faces the boulevard and Square Promo faces Claude Code Circus.
  - Zooming the map in let me finally read the arrow's direction.
- **Signs in the 3D world.**
  - Blade signs can be read from 15 to 20 m along a straight street.
  - Big fascia signs.
  - Info boards carrying the street address ("2 Singularity Boulevard", "3/4 Claude Code Circus") confirm where you are.
  - The "STADIUM →" sign and the stadium's West Gate were good landmarks.
- **The cyan target ring**, when it showed.
- **The camera looking ahead along a walk** and, at the end of "Walk there", turning to face the door.
- **Dragging down to tilt top-down** was the only way to see the layout in tight spots.
- **Drag calibration** held well in the open: 300 px was about 90°.
- **"Walk there"**: one move, a path round corners, and it ends centred at the door facing the shop. It turned a 37-move walk into 1.

## What went wrong

1. **Trapped by street furniture.** At VideoSays' north-east corner, the info board, a bollard light and the shopfront pillar formed a pocket. Walk clicks don't find a way round obstacles. Clicks ahead showed a ring but the avatar didn't move, with no hint why. About 12 moves were lost (A2 moves 17 to 28).
2. **The camera jams in tight spaces.** Pushed in by walls, it sat on the avatar's back, so I couldn't see where to click (A2 moves 7, 9, 21, 23, 24).
3. **Drag turning wasn't consistent.** About 90° per 300 px in the open, but about 90° per 120 px next to walls (A2 move 8). The camera also kept easing after a drag ended (A1 move 2).
4. **Losing my heading.** Without a compass or minimap I had to open the map just to learn my direction. The green arrow is about 15 px and couldn't be read without zooming the map in. The map's zoom and pan reset every time it opens.
5. **"Too far" clicks fail silently.** A run click that was too far did nothing, and no pink ring was left to see (A2 move 2). Another click stopped short of the corner I aimed at (A2 move 4).
6. **Clicks on signs are taken as clicks on the sign.** A walk click that landed on a blade sign opened the project pill instead of walking (A2 move 34).
7. **Scroll-zoom was mostly dead.** It was already at maximum zoom-out, and collisions override the zoom. A big zoom-in jumped the camera to an odd angle and never reached first person.
8. **Gaps between buildings and corners are very dark.**
9. **The map doesn't show what blocks you on the pavement**: info boards, bollards, zebra crossings. What looks open on the map isn't open in 3D.
10. **The help panel covers the top quarter** at load, and the pane turned portrait mid-test, which narrowed the view.
11. **Where to stand at the door was a guess.** My Part A end points were 1.3 to 1.9 m off the "Walk there" spot, both further inside the door recess.

## What I'd change

**Controls**
- **A heading-up minimap.** Robin asked about this mid-test; my answer is below.
- **Make walk clicks find a way round small obstacles**: info boards, bollards, pillars. Or, at the least, show "blocked" clearly: a red ring plus a short message, and the avatar turning to face the obstacle.
- **When a click is too far**, walk 20 m toward it instead of refusing. Or keep the pink ring visible for a second or two, with the distance.
- **Camera collision**:
  - When the camera is pushed closer than about 2 m, lift it over the shoulder or toward top-down instead of pressing it onto the avatar's back.
  - Make pillars, boards and walls between the camera and the avatar see-through.
- **Deterministic drags**: a fixed number of degrees per pixel, no matter what's nearby, and no easing after mouse-up. Or a small compass in the HUD so drift is visible.
- **The map**:
  - A bigger, clearly pointed player arrow.
  - Remember zoom and pan between opens, and centre on the player.
  - Show the info boards and bollards on the pavement.
- **Clicking a sign while walking**: let a click on a sign's lower part, or near the ground, count as a walk. Or make signs need a second click.
- **Fold the help panel by default**, or fold it after the first move. As it is, it covers the top quarter of the view at load.

**The city**
- **Mark where to stand at each door**: a mat or glow on the pavement. That would settle "where a person stands to go in".
- **Keep a clear 2 m lane** between info boards and shopfronts, and keep bollards out of that lane. Put info boards beside the door rather than at a building's corner.
- **Light the corners and the gaps between buildings.**
- **Street-name signs at junctions.** The map has street names, but in 3D only info-board addresses and "STADIUM →" told me where I was.

## Robin's question mid-test: a GTA-style minimap?

Answered in chat during walk A2. In short: yes, and it's the change I'd most want.
- **What it fixes:** my main failure was not knowing which way I was facing. I opened the full map 8 times in walk A2, mostly for that, and the arrow was too small to read.
- **Heading-up:** it should turn with the camera, with a small N marker.
- **Size:** big enough to read in an 800 px screenshot, about 180 to 220 px. My zoom crops the screenshot without enlarging it.
- **What to show:** frontage edges and shop names, and the clicked target or destination.
- **Where:** bottom-left, away from the mute button. The help panel takes the top.
- **What it won't fix:** the trap and camera jam at VideoSays' corner. Those need the walking and camera changes above.
- **Draw cost:** as a 2D HTML/SVG overlay it should stay off the 3D draw budget.
