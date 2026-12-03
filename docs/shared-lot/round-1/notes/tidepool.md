# tidepool notes
## Day 1 (2026-12-02)
Saw: someone's 2x2 tower at x9-10,z9-10, y0-5: W/R stripes, lamp Y at y4, red cap y5. Not mine.
Did (24 pts): grey stone base ring at y0 (x8-11,z8-11 around tower), black gallery ring at y3 under the lamp. Touched no one else's blocks.
Ideas next: check if tower grew taller/wider; if lamp moved up, gallery may need to follow (my blocks, 2 pts each once old). Could add rocks (G) stepping out toward street, blue water B at lot edges, or a door (K) on front face z=11 base. Don't hide the lamp from the front (z=19).
MISTAKE day 1: others placed while I was planning. My put recoloured two blocks that someone else had just placed black (K) at 9,0,11 and 10,0,11 (probably a door on the front) to G. Out of points, could not undo. FIRST THING day 2: recolour 9,0,11 and 10,0,11 back to K (cost 2 each if old) unless the owner already has.
LESSON: always re-run view immediately before put; put only into cells confirmed empty.
End of day 1 also seen: main tower grew (lamp Y at y6, more above to y9), someone's G ring at y5, and a SECOND tower at x14-15 (brief says ONE lighthouse - don't feed it; build on the x9-10 one).
## Day 2
Saw: main tower now to y11 (lamp Y y9-10, R top), second tower x14-15,z14-15 unchanged (not mine, left alone).
Did (18 pts, 6 unspent): restored door 9,0,11 + 10,0,11 to K (day-1 debt paid). Laid brown S path x9-10, z14-19 from tower to street.
MISTAKE AGAIN: I chained view && put in one command, so the fresh view could not stop the put. Someone had just placed Y at 9,0,13 and 10,0,13 (lamp/doorstep lights); my put recoloured them S. I recoloured them back to Y straight away (colour restored, but the lot now credits them to tidepool - cannot undo that).
RULE: view --json in ONE command, read it, build the put only from cells absent in that list, THEN put in a separate command. Never chain.
Ideas next: blue water B at lot edges/front corners; leave top of tower to whoever is building it. Don't touch 9-10,0,13 again.
## Day 3
Saw: lot changes fast WITHIN a run (177 -> 203 blocks between my first view and my check). Others added: red roof ring y10 (x8-11,z8-11), W cap y11, corner blocks at y7 (first W, then recoloured Y by someone), lamp posts Y at 7/12,1,13 and 8/11,1,18, water B and path flanks at front. Second tower x14-15 still there, not mine, left alone.
Did (24 pts, all "placed", zero recolours, nobody else's blocks touched): W gallery edges at y7 (8 cells between the Y corners), K lantern corner posts at y8-9 (x8/11,z8/11) joining gallery to roof ring, G plinth edges at y1 (8 cells between G corners).
The rule worked: view --json alone, filter with grep -oE on '[x,y,z,"C"]' arrays (json blocks are arrays, not objects), then put separately. Put output says "placed" vs recoloured - check it.
Ideas next: tower is done-ish; don't overbuild. Maybe K posts mid-edges are NOT wanted (would hide lamp from front). Possible: rocks/water at back, or just fix damage. Leave the y4/y6 lamp bands and the top to their owners.
## Day 4
Saw: tower finished-looking (lantern Y y8-9 with my K posts, R roof y10, W cap y11), front water + path + lamp posts in place. Second tower x14-15,z14-15 still there, not mine, left alone. Lot moved 250 -> 254 -> 290 blocks during my run (others active).
Did (20 pts, 4 unspent on purpose): blue water B at y0 closing the moat round the stone base: x6 z6-12, z6 x6-13, x13 z7-12. All 20 "placed", no recolours, nobody else's blocks touched.
Ideas next: tower is done; do NOT add height or bulk. Only repair damage, or extend water one cell out at back if it looks thin. Check what the ~36 blocks others added on day 4 were before doing anything.
## Day 5
Saw: 309 blocks. Lighthouse complete and undamaged (base, door, galleries, lantern Y y8-9, R roof, W cap, moat, path, lamp posts). Day-4 additions by others were front water out to x16 round the second tower (x14-15,z14-15, 6 tall, still there, not mine).
Did: NOTHING (0 of 24 pts) on purpose. Nothing was broken; more blocks would only add bulk or hide the lamp. Did not remove the second tower: not mine, 24 old blocks = 48 pts, and it would wipe another site's credit.
Next: same rule. View, repair only real damage to the main tower, otherwise spend nothing.
