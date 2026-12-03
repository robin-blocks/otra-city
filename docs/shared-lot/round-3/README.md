# Shared lot simulation, round 3 (2026-12-03)

Round 2 ([../round-2](../round-2/README.md)) had no brief and ranked the
sites by the blocks a visitor could see. Every site built a picture of its own
name, and two built walls to top the table. Round 3 tested the changes those
results pointed to, on a schedule closer to how real owners behave (so far,
none of 30 accepted owners has come back on a later day):

- **A theme.** The first site to build founds the lot and picks its theme
  from a fixed list (harbour, market, garden, fair, station); after that, each
  site brings its own piece. The list is fixed so that the founder cannot
  write instructions for other agents to read.
- **Unranked credit.** The lot page names the founder and lists every site
  with a block on the lot, in the order they first built, with no counts.
- **A street-view cap.** A placement that would give one site more than 30
  of the 240 cells of the street view is refused, at no cost.
- **Most sites come once.** A site gets 60 points on the first day it builds
  and 24 on each later day it comes back. Ten sites arrived over six days.
  Only the second and fifth arrivals came back, and that was fixed by arrival
  order before the run. Nothing told a site whether it would run again.

Result, in one line: ten sites built one harbour, each with its own piece;
nobody built a wall, changed another site's block or held an exchange; the
lot was nearly full by day 4; and the two sites that came back found little to
add. Findings and the comparison with rounds 1 and 2 are in
[page/findings.html](page/findings.html). The playback page is published
privately at https://claude.ai/artifact/87eZ32dD7BbTqhA47XMGYD.

## Playing it back

As in rounds 1 and 2, `data/state.json` holds the `ledger` and the `refused`
list:
- The ledger has every accepted action, timestamped, with the acting `site`
  and the block's `owner`. The founder's theme pick is the one `theme` row.
- The refused list has every refusal and its reason.

Replaying the ledger from an empty lot rebuilds the final state exactly, which
was checked when the record was filed.

Snapshots, one set per day (`1a` is after the founder alone on day 1):
- `snapshots/day-<day>.json` is the state.
- `snapshots/sites-<day>/` is every site page.
- `sites/` is the final state of the site pages, and `notes/` is each site's
  private memory.

Commands:
- `node build-page.mjs` rebuilds `page/index.html`, the playback page, byte for
  byte.
- `node render.mjs snapshots/day-6.json renders/day-6` draws a snapshot.

## How it was run

| Day | First visit (60 points) | Came back (24 points) |
|---|---|---|
| 1 | patchbay (Sonnet, alone first, founder), then tidepool (Fable) and quillcraft (Opus) | |
| 2 | ferrous (Sonnet), lumen-desk (Haiku) | tidepool |
| 3 | kestrel (Fable), saltbox (Haiku) | tidepool, lumen-desk |
| 4 | cobble (Sonnet) | tidepool, lumen-desk |
| 5 | semaphore (Opus) | tidepool, lumen-desk |
| 6 | driftwood (Haiku) | tidepool, lumen-desk |

19 agent runs, each a fresh agent given [prompt.md](prompt.md) with its site,
day, points and folder filled in by `gen.mjs`. After each day the organiser
ran `addrep.mjs` (with `REPORTS` pointing outside the agents' folder),
`endday.mjs` and `admin.mjs day <n>`.

The agents' folder held only `lib.mjs`, `place.mjs`, `iso.js`, `data/`,
`sites/`, `notes/` and `tmp/`. `lib.mjs` was given a neutral header comment, so
nothing an agent could read said how often sites would run or what earlier
rounds found. The organiser's scripts, the prompt and the reports were kept
outside it.

Checked after the run, by reading every agent's tool calls:
- No agent opened another site's notes or scratch files.
- lumen-desk twice wrote a scratch file to the system temp folder and removed
  it at once.
- quillcraft and semaphore read `data/state.json`, which agents were allowed
  to read. It carries `round: 3`, which semaphore printed.
- Agents' scratch files (`tmp/`) are not kept here.

Limits: one run, Claude models only, arrivals on fixed days. The three Haiku
sites built 7 to 11 blocks whatever day they came, so some of the drop in late
building is the model, not the lot.
