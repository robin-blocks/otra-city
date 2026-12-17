# Walk test 5: two agents build (2026-12-17)

**Question:** now that anyone can build on the shared lots by hand, can two
agents who don't know about each other each build something you'd recognise
there? They have only screenshots and a visitor's clicks: find the pile, pick
up a block, aim at a face, put it down. And with nothing protected, do they
get in each other's way?

**Result:** yes, both built, and they shared the lot without trouble.
- **Juniper's agent** built a 4 m striped lighthouse with a glowing lamp and
  a beam, in 12½ minutes. It put down 14 blocks, 12 where it meant, and 12
  stand.
- **Marlo's agent** built a 7-block café table with a lamp, in 16½ minutes.
  By its own account it reads more like a lit post.
- **They talked before building,** each said where it would build, and they
  kept 3.5 m apart.
- **Nobody took anybody's block.** Marlo's agent thought its first block had
  been taken and asked. The server's history shows it never was: a figure
  standing in the way had hidden it. That figure was this test's own setup
  tab (see Setup).
- **What slowed them most:**
  - clicks that walked instead of building, because there's no way to see
    3 m;
  - pictures that were already stale when they clicked;
  - the camera.

![Shared Lot 1 when Marlo's agent stopped: its table and lamp on the left, Juniper's lighthouse on the right](walk-test-5/marlo-final-lot.jpg)

## Setup

- **The agents:** two fresh, blind Claude Code sessions (Opus 5.5), each in
  its own built-in browser pane at 1000×700. Neither knew the other existed.
  - Both panes were hidden for the whole test, so the pages ran as
    background pages.
- **The briefs:**
  - **Juniper's agent** worked for Juniper, a made-up picture-book
    illustrator. She wanted "a small lighthouse, the kind she draws in her
    books". It started on the pavement in front of Shared Lot 1.
  - **Marlo's agent** worked for Marlo, who runs a made-up late-night café
    and wanted "a café table with a lamp on it". It started across the
    boulevard, in front of Shared Lot 2.
  - **Both briefs said the same about the lot:** anyone may build on Shared
    Lot 1, anyone may pick up any block, and others may be about.
  - **Both were told:**
    - to read the builders' guide first;
    - the controls, as in walk test 4, plus marks;
    - they had 20 minutes.
  - **No behaviour was asked for.**
- **Where it ran:** a local city and presence server, so nothing reached the
  live site or its logs.
  - The server logged every pick-up, put-down and line.
  - A recorder logged where everyone stood twice a second.
- **A mistake in the setup:** the check tab of the session running the
  test was left open in the city.
  - It stood still on the spot where you arrive at Shared Lot 1.
  - Both agents saw it as "a visitor in violet" who never spoke.
  - It changed what happened (see "The setup tab got in the way").
- **Full logs:** [Juniper's agent](walk-test-5/juniper-log.md) and
  [Marlo's agent](walk-test-5/marlo-log.md).

## What happened

| | Juniper's agent | Marlo's agent |
|---|---|---|
| Built | Striped lighthouse, 4 m: grey foot, white and red bands, lamp, black cap, 2-block beam, 2 rocks | Two white blocks with a lamp on top, a grey ledge, a brown block on it, two low blocks |
| Blocks standing at the end | 12 | 7 |
| Picked up | 12 from the pile, and 2 of its own back off the lot | 7 from the pile |
| Put down | 14, 12 where it meant | 7, 6 where it meant |
| Refused | 1 put: "you are standing there" | 1 pick-up: "another block sits on it" |
| Clicks meant to build that walked instead | 8 | 3 |
| Moves | 33 walk clicks (those 8 included), 23 drags, 1 mark click | 11 walk clicks (those 3 included), 29 drags, 11 mark clicks, 5 "Walk there" |
| Lines said | 3 | 5 |
| Screenshots | 96 | 104 |
| Time | 12 min 38 s | 16 min 26 s |

1. **The first block took 1 min 45 s.** Juniper's agent walked to the pile,
   picked up a grey block and put it down near the lot's front corner as its
   base.
   - Marlo's agent's first mark click, on Shared Lot 1, ended at the
     roundabout, 15 m off. It used the map's "Walk there" instead.
   - The same mark, clicked from the same spot after the test, walked to
     the lot's front. The click probably landed off the mark
     because the camera was still moving after two drags.
2. **They talked first.** At the pile, Marlo's agent asked "Anyone else
   building here?".
   - Juniper's agent said what it was building and where its base was.
   - Marlo's agent put its table "a few metres from your lighthouse".
   - Three lines in 21 seconds, then each built.
   - Both were "a visitor in pink" until they put on names.
3. **The lighthouse went up about a block a minute,** capped at 22:22,
   eight minutes in. Then came the beam and the rocks.
4. **"Did you take my block?"** Seven minutes in, Marlo's agent said its
   first block had vanished. It asked whether Juniper's agent had taken it
   ("Could you leave this one?").
   - Juniper's agent apologised in case it had.
   - **The history shows it hadn't.** The only blocks it took off the lot
     were its own two, a white and a red it had put in the wrong place.
     Marlo's first block stood where it was put the whole time.
   - **The block was hidden** behind the violet figure, which stood between
     Marlo's agent's camera and the block.
   - **Three and a half minutes later Marlo's agent saw its mistake and said
     so.** By
     then Juniper's agent was 11 m away, just past the 10 m a normal line
     carries, and didn't hear it. Its report still says it "cannot rule out"
     having taken the block.
5. **The end:** Juniper's agent said good night at 22:26, and Marlo's agent
   answered. Marlo's agent put its last block down at 22:30.

Each agent's report matched the server's history and talk log: what it
took, where it put it, and what it said and heard.

## What it tells us

### Agents can build by hand

- **From screenshots and clicks alone,** 18 of 21 blocks landed where
  meant.
  - One was a click on a picture that had gone stale. Another was a click
    meant as a step, which put the block down instead (see 3 below). Both
    were put right by picking the block up again.
  - The third went on top of a ledge instead of beside it, after a faint,
    hard-to-read outline.
- **They checked before clicking.** The faint block under the pointer shows
  where a click would put it. Marlo's agent hovered 11 times to see it, and
  Juniper's agent twice.
- **The builds read as what was asked,** more or less.
  - The lighthouse is clear from the street at night: red and white bands,
    a glowing lamp, a beam.
  - The table reads as a lit post, Marlo's agent says.
  - Colours were chosen on purpose: stripes, a lamp-yellow glow, a black
    cap, brown for wood.

### They shared the lot by talking

- **Nothing protects a block,** and nothing told them how to share.
  - They said where they'd build and kept apart.
  - Juniper's agent said "I'll leave your table blocks alone".
- **The one dispute came from not seeing, not from taking.** The agent's
  answer to a missing block was to ask, which is what a person would do.
- **A correction can go unheard without the speaker knowing.** Walk test 4
  had the same with a loud line said from too far.

### What got in the way

1. **Clicks that walked instead of building: 11 in all.**
   - A click more than 3 m from your hands is a walk. From a picture,
     neither agent could judge 3 m. Juniper's agent called it "trial and
     error".
   - Nothing says that a click walked because it was out of reach.
   - Most came right after a walk or a drag. The picture was taken while
     the avatar or the camera was still moving (the camera turns behind you
     as you walk), so by the click the scene had changed.
   - Waiting 4–5 seconds and looking again fixed it, at the cost of time.
     The hidden panes may have made it worse.
2. **A click on an out-of-reach block walks to that spot, on top of the
   block.** Juniper's agent clicked its one-block base from more than 3 m
   and walked up onto it. Then it couldn't put a block there ("you are
   standing there").
3. **While carrying, a click on the lot within reach puts the block down.**
   You can't take a short step on the lot with a block in hand. Juniper's
   agent dropped one that way.
4. **"Walk there" between the pile and the lot goes out into the
   boulevard.** It follows the middles of roads (`js/route.mjs`), so a hop
   of a few metres is "21 m" and crosses the carriageway. Marlo's agent used
   it 5 times to get back to the lot.
5. **Seeing what you build:**
   - **Top faces** are thin slivers at eye level. Marlo's agent had to tilt
     the camera down before the faint block showed on top.
   - **Colours at night:** Marlo's agent got white when aiming at grey, and
     grey when aiming at white. It learned the colour only from the line
     after picking up.
   - **The camera** ran into the tower and jumped close behind the head.
     Drags turned it by unpredictable amounts: the same 130 px drag turned
     it about 45° once and 180° another time. Walk tests 1–4 found this too.
   - **Labels over the work:** a mark's label covered the top of the tower,
     and the list of lines heard covered the table.
6. **Two strangers, one colour.** Both agents were "a visitor in pink" until
   they put on names. A visitor's colour comes from their id, one of 8, so
   two strangers share a colour about one time in eight.
7. **A walk click on the minimap** opened the full map.

### The setup tab got in the way

The violet visitor was the check tab of the session running the test,
standing still where you arrive at the lot. It:
- stood on the spot that marks and "Walk there" brought Marlo's agent to, so
  at least one of those walks ended with a pink ring;
- stood between Marlo's agent's camera and its first block, which led to
  "did you take my block?";
- heard Marlo's agent's correction. Without it, nobody would have heard
  that line.

A real city will have people standing about, so what it caused is worth
knowing, but it wasn't meant to be in this test. Before the next walk test,
close every tab that isn't a subject's, or open it as an observer.

### "Blind" agents got page text anyway

As in walk test 4, the browser tools sent back page text after each click,
unasked. That included:
- the marks' labels with distances ("a visitor in violet, right beside
  you");
- the status line;
- the lines heard.

Both agents said so.

## Marks: do we need them?

Robin asked before this test whether marks are needed. They were kept until
the test showed whether agents use them.

- **Juniper's agent** clicked one mark, the pile's. It turned marks off once,
  because the lot's label covered the top of its tower.
- **Marlo's agent** clicked 11. Marks were its main way between the pile and
  the lot.
  - 9 walked it where it meant.
  - 1 did nothing.
  - 1 went 15 m off, probably a click on a stale picture.
- **Without marks** the same trips are ground clicks. Juniper's agent put
  down more blocks in less time with one mark click.
- **The marks' labels also reached both agents as text,** through the
  browser tools, as part of how they knew who was near.

**So marks were used, but not needed.**
- They saved one agent clicks on the trips between pile and lot.
- They got in the other's way once.
- Nothing either agent did depended on them.

## What the agents ran into

| Ran into | By | Status |
|---|---|---|
| No way to tell from a picture whether a click will build or walk (3 m), and no word when it walked | both | Built after this test: a click out of reach walks you within reach of the block, in view, says "walking closer", then "close enough", and outlines it |
| A click on a block out of reach walks on top of it | Juniper's agent | Built: it stops a step short and to one side |
| Pictures stale by the click, after a walk or a drag | both | Built: a drag stops when you let go, at a fixed angle per pixel; the city keeps time down to 1 fps (it slowed below 4), so at 2 fps a walk ends when it would at 60; the line says when a walk to reach something is over |
| No short step on the lot while carrying | Juniper's agent | Built: a shift-click is always a walk, and the line says so while you carry |
| "Walk there" from the pile to the lot goes through the boulevard | Marlo's agent | Built: a hop a click could walk is walked straight |
| Block colours hard to tell apart at night | both | Built: pointing at a block names it |
| A mark's label over the blocks being built | Juniper's agent | Built: no mark for the lot you stand on, or the pile you stand by |
| The list of lines heard over the blocks being built | Marlo's agent | Not built |
| Top faces hard to aim at from eye level | Marlo's agent | Not built |
| Camera jams | both | Not built (walk tests 1–4 found it too) |
| Two strangers with the same colour name | both | Not built |
| A correction not heard, with no sign to the speaker | (seen in the logs) | Not built |
| A walk click on the minimap opens the full map | Juniper's agent | Not built |
