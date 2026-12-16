# Click-to-walk + map navigation test, 2026-12-15 (test subject's log)

Subject: a fresh session that read nothing in the repo and none of the sibling notes (to stay blind to the layout).
Dev server: `viewer`, landed on port 5174 (5173 was taken). Stopped after the test.

## Walk 1: PasteGuard → ARRIVED at (35.58, 7.65)

Time ~5.5 min (18:13:55 → 18:19:25, including page load).
Moves: 10 (7 walk clicks, 3 drags). Scrolls 2. Map opens 2. Screenshots ~28, plus 4 zooms.

1. Map (free): PasteGuard is 3 plots east of City Hall on the same (south) side; green arrow points south at City Hall, so east is screen-left.
2. **Drag 1**, 250 px right, to look east. Camera turned to look WEST (wrong way): dragging right turns the view clockwise.
3. **Drag 2**, 650 px left. Next screenshot looked almost back at the start, so I thought it had barely moved.
4. **Click 1** on the pavement at the screen's left edge, meant to go east. **Unexpected:** the avatar crossed into the road and stopped by the north kerb in front of PromptFrenzy. Across the next 4 screenshots the camera kept swinging (E → N → NW → W) while it walked. Drags seem to keep applying for many seconds at the pane's low frame rate, so the screen I clicked on was not the one I'd seen.
5. Map (free): still within a few metres of the start.
6. **Drag 3**, 380 px right, then waited 8 s. Screenshot showed the camera facing east down the boulevard.
7. **Click 2** on the road ahead-right, meant to go east about 15 m. **Unexpected:** the avatar walked back south to the City Hall pavement. The camera was probably still turning.
8. From here I stopped dragging. The camera stays facing south (towards the shopfronts) and pans with the avatar, so clicking the pavement at the screen's left edge moves you about 6-8 m east.
9. **Click 3** (left edge) took me to Fernseed. Two scrolls zoomed out only slightly.
10. **Click 4** (left edge): Fernseed's east end.
11. **Click 5** (left edge): in front of 4QGSX. The camera was across the road; I could read "PasteGuard" on a board to the left (zoom).
12. **Click 6** on what I took to be PasteGuard's door, about 12 m away. **Stopped short:** at PasteGuard's west end, by its info board, about 5 m from the door. I'd probably clicked the frame or a window from that angle.
13. **Click 7** on the doorway, the lit recess under the PASTEGUARD sign. Stopped in the doorway. ARRIVED.

## Walk 2: Square Promo Card Maker → ARRIVED at (53.46, 27.17)

Time ~4 min 50 s (18:19:35 → 18:24:25).
Moves: 11 (11 walk clicks, 0 drags; 10 were shift-clicks to run). Scrolls 2 (1 in-world, 1 on the map). Map opens 3. Screenshots ~20, plus 7 zooms.

1. Map (free): Square Promo is on the cross street south of the east roundabout, the second plot south (after 视频说 VideoSays), and faces east.
2. **Clicks 1-6**: left-edge pavement clicks, 1 plain and 5 shift-clicks (run 5.5 m/s), about 6 m each: Fernseed W → Fernseed → Fernseed/4QGSX → 4QGSX → 4QGSX/PasteGuard → happened to stop in front of PasteGuard's door.
3. **Click 7** (left edge): just past PasteGuard, at the mouth of a narrow back gap between PasteGuard and VideoSays. Zebra crossing on screen-left.
4. Map (free, recentred on me): confirmed I was just east of PasteGuard, the corner one plot further east.
5. **Click 8** (left edge): a very dark covered porch on VideoSays' north side. The cross street was visible running away on screen-left (with "Soar Agent" glowing at its far end), plus a slanted board at the corner.
6. **Click 9** on the ground just left of that board. This put me on the cross street's west pavement with the camera looking straight down it (south), facades on the right. Big improvement in view.
7. **Click 10**, shift-click on the pavement about 15 m ahead. **Overshot:** ran past Square Promo and stopped about 5-8 m beyond its door. The facades were dark and edge-on, so I couldn't read names until I was beside it: the sign "SQUARE PROMO CARD MAKER" and the board were then right next to the camera.
8. **Click 11** on the door (a dark framed opening under an orange-lit lintel, between a lit window and an orange strip). Walked back north and stopped. The camera was jammed against the wall, so I couldn't judge the result from 3D.
9. Map (free), zoomed in with scroll: green arrow on Square Promo's frontage line, about 1 m north of the frontage's centre. ARRIVED.

## Unexpected clicks (all)
- W1 click 1: meant east along the pavement, went across the road to the far kerb (camera still turning after drags).
- W1 click 2: meant east along the road, went back south to City Hall (same cause).
- W1 click 6: clicked the shopfront from about 12 m and stopped about 5 m short of the door, by its info board.
- W2 click 10: overshot the target shop. It was my choice of spot, not the click, but the shop was invisible until I was past it.
- No pink rings, no board pills.

## Easy
- The map. Names, sides of the street and the corner were all clear. Map looks being free made this cheap.
- Clicking the door itself when close (W1 click 7, W2 click 11) both landed right in the doorway.
- With no drags, the default camera (facing the shopfronts, panning along with you) and screen-edge pavement clicks were reliable, about 6-8 m per click.
- Shift-click running worked and cut wall time.

## Hard
- Drags. At the pane's frame rate the orbit seems to keep turning (or easing) for 10+ s after the drag ends. You can't tell when it has stopped, so later clicks land on a different scene from your screenshot. Drags cost 3 moves and 2 bad walks in walk 1.
- Distance per click. The fixed camera faces across the street, so you only see about 8 m along the pavement and can't use the 20 m reach.
- Dark, edge-on facades on the cross street. I couldn't read a shop name until I was level with it.
- Near walls the camera crowds into the building and you can't see yourself at the door.
- No arrival check in 3D. I had to open the map to confirm walk 2.

## Wanted
- A camera that settles at once after a drag, or a "camera settled" cue, or turn-by-click (e.g. click a screen-edge arrow to turn 90°).
- Map clicks that set a walk target (a ring) rather than teleport, still walked on foot.
- A camera that looks along the direction of travel while walking, so you can see 20 m ahead.
- Shop names readable from the street at an angle (a projecting sign, or the name on the board facing the road).
- A small "you're at <shop>'s door" toast when standing in front of a door.
