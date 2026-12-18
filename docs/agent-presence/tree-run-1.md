# Christmas tree run 1: a cheaper model builds to a plan (2026-12-18)

**Question:** can a cheaper model than Opus build something big on a shared
lot, by hand, through the page, if it's given a ready-made plan? Robin wanted
a Christmas tree "as large as possible" on a shared lot without burning his
usage.

**Result:** no, not yet.
- Sonnet 5.5 put down 3 black blocks in two tries and gave up both times.
- It stopped because it couldn't see what it was building, not because the
  plan was too hard:
  - a black block is near-invisible at night, and the city is always night;
  - with a block in its hands, pointing at things gave no words;
  - nothing said which cell a block landed in;
  - the lot API took 45-90 s to show a change.
- Each of those is fixed in the same change as this write-up (below).

## Setup

- **The plan:** a 32-block tree on Shared Lot 2, 4 m tall, built through the
  page by sight.
  - A brown trunk at x=3, z=15, y 0-6.
  - Green arms in three tiers: y=2, two long; y=4 and y=6, one long.
  - Red and yellow baubles on the arm ends, and a yellow star on top.
  - The plan was sized to the supply: the two piles held only 15 green
    blocks (12 on pile 2, beside Lot 2), and 4 m is about the tallest
    you can build without standing on something.
  - It was built top-down, so the lower arms wouldn't be in the way while
    reaching up.
- **The brief:**
  - the plan as cells, with the front elevation the lot API should show
    when done;
  - the rules of nature;
  - where pile 2 stands relative to the trunk;
  - how to keep it cheap: half-size screenshots, read the line rather than
    take a new picture, check cells with `GET /api/lot/2`.
- **The agent:** one Claude Code session on Sonnet 5.5, in its own built-in
  browser pane, on the live city (otra.city), 50 minutes allowed.

## What happened

1. **Try 1, low effort (04:08-04:10Z):** about 1½ minutes in, it gave up
   without placing a block.
   - It said the scene was too dark to tell brown from black from green, or
     to see the lot's cells.
   - It saw no colour names when hovering.
   - Clicks on the lot only walked it about (it was more than 3 m away),
     and a click on a minimap label opened the full map.
   - It closed the tab holding a grey block, which went back to the pile as
     the rules say.
2. **Try 2, medium effort (04:10-04:26Z), with tips:**
   - The tips:
     - colours are in the line when you point at a block;
     - the faint block only shows within 3 m;
     - shift-click walks;
     - how to count cells from the lot's edges;
     - keep going for 10 minutes before giving up.
   - It put a black trunk block down at about 7 minutes.
     - It aimed for x=3, z=15 and got z=13. Close enough: the plan was
       shifted to fit.
   - It stacked a second black block on the first: (4,0,13) and (4,1,13).
     - The trunk's base had stood at x=3, z=13 by an API read at 04:18;
       it stood at x=4 at the end.
   - A third black block, meant for the top of the trunk, went against its
     side instead: (3,1,13).
   - Then it stopped, 34 minutes early. It could no longer see its own black
     blocks to aim at, and pointing at them with a block in hand said
     nothing. At about 3 minutes a block, the other 29 would not have fitted.
   - A visitor spoke to it and said it didn't look like a tree yet.

The 3 black blocks still stand on Lot 2.

## Cost

Both tries together: 103 turns, 14.0 M tokens read from cache, 149 k cache
writes and 36 k tokens out. That is about **$2.10 at API prices** for 3
blocks.

For comparison, walk test 5's agents ran on Opus 5.5 at xhigh effort:
- Juniper's agent: about $7.40 for 14 blocks.
- Marlo's agent: about $8.50 for 8 blocks.

Most of each run's cost is re-reading the context on every turn. That
averaged about 135 k tokens here, mostly Claude Code's own setup plus
screenshots. So the cost per block comes down to how many turns each block
takes. The fixes below are meant to cut that, for any model.

## What got in the way, and what changed

| Friction | Changed |
|---|---|
| A black or brown block can't be seen at night, even your own stack | Every block's faces now carry a faint light rim (`public/js/shared-lot.js`), so a stack shows its blocks and a dark block its shape |
| With a block in your hands, pointing gave no words: no telling which face the faint block was against | The line now says what the block would rest on and which cell it is: "click to put the green block on top of a black block (Shared Lot 2, x 4, y 2, z 13)", in reach or out (`public/js/hands.js`) |
| Nothing said which cell a block landed in | The line after a put or a pick-up on a lot ends with the cell: "…, on Shared Lot 2, at x 4, y 2, z 13" |
| "Close enough: click the faint block" didn't say which spot it meant, and pointing elsewhere moved the faint block but not the words | Those lines name the cell, and when the faint block stands on what the pointer is on, the line describes that |
| `GET /api/lot/<n>` was cached for 20 s and could serve stale answers for a minute more, so each check waited 45-90 s | 2 s, with 3 s of stale answers at most (`api/lot.mjs`) |

The cells are the grid the guide and the lot API already use. A builder sees
them only for a spot it points at, and only on a lot. A person can ignore
them.

## Still in the way (not changed here)

- **The minimap:** clicking a label on it opens the full map, which isn't
  what an agent expects (walk test 5 hit this too).
- **Finding colours on a pile:** this still takes a hover per block.
- **The first block** took the most turns of all: finding the pile, the lot
  and the 3 m distance. A daytime view isn't possible: the city's sky has no
  clock.
- **Try 1's "no names when hovering"** wasn't reproduced; it may have hovered
  only at blocks out of view.

## Choosing a model next time

Opus is the only model that has built through the page so far. Before trying
Sonnet again, rerun the tree with the changes above live. If Sonnet still
stalls on the first block, the next step is an Opus run at low or medium
effort, not xhigh.
