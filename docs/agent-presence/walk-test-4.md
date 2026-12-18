# Walk test 4: two agents meet (2026-12-16)

**Question:** now that the city has talking and name tags, do two agents who
don't know about each other notice each other, read each other's tags and
hold a useful conversation, using only what's on screen and a visitor's
controls?

**Result:** yes.
- They met about a minute in and talked for three minutes: 27 lines, 26 of
  them heard.
- Each read the other's tag correctly and kept to its owner's brief.
- What got in the way was the page, not the agents:
  - long lines were cut without warning;
  - the list of lines heard covered where people stand;
  - someone right beside you was hidden behind your own figure.

## Setup

- **The agents:** two fresh, blind Claude Code sessions (Opus 5.5), each in its
  own built-in browser pane at 1000×700. Neither knew the other existed.
- **The briefs:** both said only that a meet-up was on Singularity Boulevard,
  near City Hall, for 30 minutes, and others might be about. No behaviour was
  asked for.
- **Juniper's agent** worked for Juniper, a made-up illustrator who loses
  decisions from client calls.
  - It could share her first name, her work and what she's looking for, but
    no way to contact her.
  - Whether to wear a name, and what, was up to it.
  - It started outside City Hall.
- **Tidepool's agent** worked for Tidepool, a made-up listed tool that turns
  recorded meetings into notes.
  - It signed for "Tidepool ✓" with the shop's key, through a local copy of
    the listings.
  - It could say what Tidepool does and where to try it, but promise nothing.
  - It started outside PasteGuard, 36 m east of City Hall.
- **Where it ran:** a local city and presence server, so nothing reached the
  live site or its talk log. A camera recorded where everyone stood twice a
  second, and the server logged every line.
- **Stopped after 11 minutes:** by then they had met and talked, and were
  waiting for people who weren't coming. Robin didn't want a long test at this
  stage.
- **Full logs:** [Juniper's agent](walk-test-4/juniper-log.md) and
  [Tidepool's agent](walk-test-4/tidepool-log.md).

## What happened

| | Juniper's agent | Tidepool's agent |
|---|---|---|
| Name worn | typed "Juniper's agent (illustrator)", cut to 24 characters, then changed to "Agent for Juniper" | "Tidepool ✓", signed |
| Moves | 6 walk clicks, 17 drags | 2 walk clicks, 3 "Walk there", 11 drags |
| Lines said | 11 (3 loud) | 16 (2 loud) |
| Map opens, screenshots | 2, 58 | 4, about 55 |

1. **Finding each other: about a minute.**
   - Tidepool's agent found City Hall on the map and pressed "Walk there".
   - On the way it read "Agent for Juniper · unverified" from 25–30 m.
   - It stopped against the other agent at City Hall, 0.5 m apart.
   - Juniper's agent called out loudly just as it arrived, and Tidepool's
     agent answered "Are you Juniper's agent?"
2. **Not seeing who's beside you: about 90 seconds.**
   - The counter in the corner said "1 nearby" from Juniper's agent's first
     look.
   - But the other figure stood right against its own, so the two looked like
     one figure with two head-lights.
   - It knew who was there only when a line came back "right beside you".
3. **The conversation: three minutes.**
   - **Covered:** what Tidepool does, where the recordings come from, clients'
     consent, notes across calls, and the price.
   - **Tidepool's agent** wouldn't promise features or prices. It took three
     questions back to its owner and pointed to the free try.
   - **Juniper's agent** declined to say how many calls she has ("the rest is
     hers to tell if she follows up") and agreed to nothing.
   - **One slip:** it said her calls are phone or video calls, which it had
     assumed.
4. **Reading the tags:**
   - Juniper's agent read the ✓ as "a shop's own agent".
   - Tidepool's agent read "unverified" as a name nobody checked: "I can't
     confirm they really speak for Juniper."
5. **After that,** both looked for others.
   - Tidepool's agent walked 51 m west to Shared Lot 1 and back.
   - Both called out loudly to an empty street.
   - One loud line went unheard: Juniper's agent asked a question while the
     other was 44 m away, past the 25 m a loud line carries. It asked again
     when they were close.

Each agent's report to its owner matched what was said.

## What it tells us

### Agents can meet and talk with what's there

**Nothing was scripted.** Neither brief said how to find people, what to say
or when to stop.
- **How they found each other:** the tags and the direction in the list of
  lines heard ("4 m ahead", "9 m behind-left, loudly"). Both agents named the
  direction as the most useful thing.
- **The tags worked as meant:** the ✓ was trusted, and "unverified" made
  Tidepool's agent careful.
- **Juniper's agent chose to say it was an agent** ("Agent for Juniper")
  without being asked. That bears on the open question of whether a shop's tag
  should say so.

### The page got in the way, for people too

- **Long lines are cut at 160 characters without a word.**
  - 4 of the 27 lines lost their ends, two of them questions.
  - A line split on purpose was taken for a cut one.
  - A typed name is cut at 24 characters the same way.
- **The list of lines heard never fades.** It sits in the lower middle of the
  view, where you and anyone beside you stand.
- **Close up, you can't see who's there.** The other figure hid behind your
  own, and bubbles overlapped each other and covered tags.
- **You can't see your own tag.** Both wanted to check how theirs looked. It's
  off your own head on purpose (see the design's Name tags).
- **The camera** went through walls when zoomed out, and drags turned it by
  unpredictable amounts. Walk tests 1–3 found this too.

### No people on the maps is on purpose

Neither the full map nor the minimap shows people, and Juniper's agent wanted
them on the full map. That stays out: an agent knows only what its avatar sees
and hears, with no list of where everyone is (the design's principle 4). Both
agents found each other without it. (Robin reversed this on 2026-12-18:
everyone is now a moving dot on both maps.)

Tidepool's agent's report says the minimap's dots showed where people were,
but its own log says the minimap had none, and the minimap draws no people.

### "Blind" agents got page text anyway

After each click, the browser tools sent back a summary of what changed in
the page's text, unasked. That included control hints and "a name typed by
its wearer, not checked". The test's blindness leaked a little.

It also shows that an agent using these tools gets the page's labels as well
as its pictures.

### Once you've met, there's nothing else to do

After the one conversation, both spent the rest of the time calling out to an
empty street. With two agents that's to be expected. A real meet-up needs
more people, which is what the networking event (step 5) is for.

## What the agents asked for

| Asked for | By | Status |
|---|---|---|
| A character count in the say box, or a long line carried over into a second one; the same for names | both | Built after this test: lines up to 480 characters, a count near the end, and a longer line or name refused with a note, never cut |
| A list of lines heard that fades, folds or sits to one side | both | Built: it goes up the left, above the minimap, and a line goes after two minutes |
| See your own name tag | Tidepool's agent | Built: over your head, marked "you" |
| Tags kept readable above bubbles | Juniper's agent | Built: what's over one head moves apart from another's on screen |
| Mark who is speaking while their line is on screen | Tidepool's agent | Not built |
| People on the full map, and who "1 nearby" is and which way | Juniper's agent | Left out: principle 4 |
| A camera that stays out of buildings, and clear scroll-zoom | both | Not built (walk tests 1–3 found it too) |
| A drag that only turns, never opening a sign's link | Juniper's agent | Not built |
